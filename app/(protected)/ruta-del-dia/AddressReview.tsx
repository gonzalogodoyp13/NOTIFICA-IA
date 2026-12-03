'use client'

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowUpRight, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  assessAddress, groupConfirmedStops, mapsSearchUrl, parseCoordinates, prepareAddress,
  type LookupResult, type NavigationTarget,
} from '@/lib/ruta-del-dia/addresses'
import { durableTarget, routePointKey, type RouteVisit } from '@/lib/ruta-del-dia/routePlan'
import RoutePlanner, { type PlanningContext } from './RoutePlanner'
import type { VisitCandidate } from '@/lib/ruta-del-dia/candidates'

export type SelectedVisit = {
  key: string
  diligenciaId: string
  rolId: string
  rol: string
  visit: VisitCandidate
}

type Decision = { state: 'confirmed'; target: NavigationTarget } | { state: 'pending' }
type SearchResult = { address: string; reference: boolean; data: LookupResult }
type Lookup = (address: string) => Promise<LookupResult>

function OriginalAddress({ visit }: { visit: VisitCandidate }) {
  return (
    <span className="break-words">
      {visit.direccion ?? 'Sin dirección registrada'}{visit.comuna && <> · {visit.comuna.nombre}</>}
    </span>
  )
}

function MapsAttribution() {
  return <span translate="no" className="whitespace-nowrap text-xs font-medium text-slate-700">Google Maps</span>
}

function MapsLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-800 underline underline-offset-4">
      {children}<ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0" />
    </a>
  )
}

function ReviewVisit({ item, decision, lookupAddress, onDecision }: {
  item: SelectedVisit
  decision?: Decision
  lookupAddress: Lookup
  onDecision: (decision?: Decision) => void
}) {
  const { visit } = item
  const prepared = prepareAddress(visit.direccion, visit.comuna?.nombre ?? null)
  const [address, setAddress] = useState(prepared.lookup)
  const [mode, setMode] = useState<'address' | 'reference'>('address')
  const [reference, setReference] = useState('')
  const [coordinates, setCoordinates] = useState('')
  const [searchResult, setSearchResult] = useState<SearchResult | null>(null)
  const [searching, setSearching] = useState(false)
  const id = useId()
  const isReference = mode === 'reference'
  const referenceLookup = prepareAddress(reference, visit.comuna?.nombre ?? null).lookup
  const query = isReference ? referenceLookup : prepareAddress(address, null).lookup
  const visibleResult = searchResult?.address === query && searchResult.reference === isReference ? searchResult.data : null
  const match = visibleResult?.status === 'found' ? visibleResult.match : null
  const assessment = match && !isReference ? assessAddress(prepared, query, match) : null
  const pin = parseCoordinates(coordinates)
  const canConfirmMatch = !!match?.point.placeId && (isReference
    ? match.types.some(type => ['intersection', 'establishment', 'point_of_interest', 'park', 'premise', 'subpremise', 'street_address'].includes(type))
    : assessment?.specific)

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (query.length < 3 || query.length > 350 || searching) return
    setSearching(true)
    setSearchResult(null)
    try {
      const data = await lookupAddress(query)
      setSearchResult({ address: query, reference: isReference, data })
    } finally {
      setSearching(false)
    }
  }

  function confirm(target: NavigationTarget) {
    onDecision({ state: 'confirmed', target })
  }

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 bg-gradient-to-r from-slate-100 to-slate-50 px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-600">ROL {item.rol}</p>
          <h3 className="mt-1 break-words text-base font-semibold text-slate-950">{visit.nombre ?? 'Por identificar'}</h3>
        </div>
        <span className={
          'rounded-full px-2.5 py-1 text-xs font-semibold ' +
          (decision?.state === 'confirmed' ? 'bg-teal-100 text-teal-900' :
            decision?.state === 'pending' ? 'bg-slate-100 text-slate-700' : 'bg-amber-100 text-amber-950')
        }>
          {decision?.state === 'confirmed' ? 'Destino confirmado' : decision?.state === 'pending' ? 'Pendiente' : 'Revisar dirección'}
        </span>
      </header>

      <div className="space-y-4 p-4 sm:p-5">
        <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
          <p className="font-semibold text-slate-950">Dirección de la demanda</p>
          <p className="mt-1"><OriginalAddress visit={visit} /></p>
          {prepared.details.length > 0 && (
            <p className="mt-1 text-slate-600">Unidad o acceso · {prepared.details.join(' · ')}</p>
          )}
        </div>

        {decision ? (
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="min-w-0 text-sm text-slate-700">
              {decision.state === 'confirmed' ? (
                <>
                  <p className="break-words font-semibold text-slate-950">
                    {decision.target.kind === 'reference' ? 'Punto de referencia · ' : 'Destino · '}{decision.target.label}
                  </p>
                  <MapsLink href={mapsSearchUrl(decision.target.label, decision.target.point)}>Ver destino en Google Maps</MapsLink>
                  {decision.target.source === 'google_maps' && <p className="mt-1"><MapsAttribution /></p>}
                </>
              ) : <p>Esta visita sigue pendiente y queda fuera de las paradas de la ruta.</p>}
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => onDecision()}>Volver a revisar</Button>
          </div>
        ) : (
          <>
            <fieldset className="flex flex-wrap gap-2 text-sm">
              <legend className="sr-only">Tipo de destino</legend>
              {(['address', 'reference'] as const).map(option => (
                <label key={option} className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 font-medium text-slate-800 has-[:checked]:border-teal-400 has-[:checked]:bg-teal-50">
                  <input type="radio" name={id + '-mode'} checked={mode === option} onChange={() => setMode(option)} className="accent-teal-700" />
                  {option === 'address' ? 'Dirección' : 'Punto de referencia'}
                </label>
              ))}
            </fieldset>

            <form onSubmit={search} className="space-y-2">
              <label htmlFor={id + '-lookup'} className="field-label">
                {isReference ? 'Nombre, dirección o cruce de calles' : 'Dirección para buscar'}
              </label>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <Input id={id + '-lookup'} value={isReference ? reference : address} maxLength={350} onChange={event => isReference ? setReference(event.target.value) : setAddress(event.target.value)} />
                <Button type="submit" variant="outline" disabled={searching || query.length < 3 || query.length > 350}>
                  {searching ? 'Buscando…' : 'Buscar en Google'}
                </Button>
              </div>
            </form>

            <div aria-live="polite">
              {visibleResult?.status === 'unavailable' && (
                <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">La búsqueda no está disponible. Puedes volver a intentar o usar un punto de referencia.</p>
              )}
              {visibleResult?.status === 'not_found' && (
                <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">Google no encontró un punto para esta búsqueda. Revisa la dirección o elige un punto de referencia.</p>
              )}
              {match && (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="min-w-0 break-words font-semibold">{match.formattedAddress ?? 'Ubicación sugerida'}</p>
                    <MapsAttribution />
                  </div>
                  {assessment && assessment.issues.length > 0 && (
                    <ul className="list-disc space-y-1 pl-5 text-amber-950">
                      {assessment.issues.map(issue => <li key={issue}>{issue}</li>)}
                    </ul>
                  )}
                  {assessment && !assessment.specific && <p>Para navegar a esa zona, elige un punto de referencia concreto.</p>}
                  {isReference && match.partial && <p className="text-amber-950">Google encontró una coincidencia parcial. Comprueba el punto en el mapa.</p>}
                  {!isReference && !match.point.placeId && <p>Para usar esta ubicación, elige un pin como punto de referencia.</p>}
                  {isReference && !canConfirmMatch && <p>Busca un lugar más específico o elige un pin en el mapa.</p>}
                  <div className="flex flex-wrap items-center gap-3">
                    <MapsLink href={mapsSearchUrl(query, match.point)}>Comprobar ubicación en Google Maps</MapsLink>
                    {canConfirmMatch && <Button type="button" size="sm" onClick={() => confirm({
                      kind: mode,
                      source: 'google_maps',
                      lookupLabel: isReference ? reference.trim() : query,
                      label: isReference ? reference.trim() : match.formattedAddress ?? query,
                      point: match.point,
                    })}>{isReference ? 'Confirmar referencia' : 'Confirmar destino'}</Button>}
                  </div>
                </div>
              )}
            </div>

            {isReference && (
              <div className="space-y-2 rounded-xl border border-slate-200 p-3">
                <MapsLink href={mapsSearchUrl(referenceLookup || prepared.lookup || 'Chile')}>Elegir un pin en Google Maps</MapsLink>
                <p id={id + '-pin-help'} className="text-sm text-slate-600">Elige un pin en el mapa y pega sus coordenadas aquí.</p>
                <label htmlFor={id + '-pin'} className="field-label">Coordenadas del pin</label>
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <Input id={id + '-pin'} aria-describedby={id + '-pin-help'} maxLength={80} placeholder="-33.4489, -70.6693" value={coordinates} onChange={event => setCoordinates(event.target.value)} />
                  <Button type="button" disabled={!pin} onClick={() => {
                    if (pin) confirm({ kind: 'reference', source: 'manual_pin', label: reference.trim() || 'Pin elegido en el mapa', point: { coordinates: pin } })
                  }}>Confirmar pin</Button>
                </div>
                {coordinates.trim() && !pin && <p className="text-sm text-amber-950">Ingresa latitud y longitud separadas por una coma.</p>}
              </div>
            )}

            <Button type="button" variant="ghost" size="sm" onClick={() => onDecision({ state: 'pending' })}>
              Dejar visita pendiente
            </Button>
          </>
        )}
      </div>
    </article>
  )
}

function routeVisit(item: SelectedVisit): RouteVisit {
  return {
    diligenciaId: item.diligenciaId,
    candidateId: item.visit.id,
    rolId: item.rolId,
    rol: item.rol,
    name: item.visit.nombre,
    address: item.visit.direccion,
    comuna: item.visit.comuna?.nombre ?? null,
    notificationId: item.visit.notificacionId,
    recipientId: item.visit.ejecutadoId,
  }
}

export default function AddressReview({ active, selected, planningContext, onBack }: {
  active: boolean
  planningContext: PlanningContext
  selected: SelectedVisit[]
  onBack: () => void
}) {
  const [planning, setPlanning] = useState(false)
  const [decisions, setDecisions] = useState<Record<string, Decision | undefined>>({})
  const lookupsInProgress = useRef(new Map<string, Promise<LookupResult>>())
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (active && !planning) heading.current?.focus()
  }, [active, planning])

  const stops = useMemo(() => groupConfirmedStops(selected.flatMap(visit => {
    const decision = decisions[visit.key]
    return decision?.state === 'confirmed' ? [{ visit, target: decision.target }] : []
  })), [decisions, selected])

  const pending = selected.filter(item => decisions[item.key]?.state === 'pending').length
  const readyVisits = stops.reduce((total, stop) => total + stop.visits.length, 0)
  const unreviewed = selected.length - pending - readyVisits

  function lookupAddress(address: string): Promise<LookupResult> {
    const inProgress = lookupsInProgress.current.get(address)
    if (inProgress) return inProgress
    const request = fetch('/api/ruta-del-dia/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address }),
      signal: AbortSignal.timeout(14000),
    }).then(async (response): Promise<LookupResult> => {
      if (!response.ok) return { status: 'unavailable' }
      const payload = await response.json() as { data?: LookupResult }
      return payload.data ?? { status: 'unavailable' }
    }).catch(() => ({ status: 'unavailable' } as const))
    const lookup = request.finally(() => { lookupsInProgress.current.delete(address) })
    lookupsInProgress.current.set(address, lookup)
    return lookup
  }

  const draft = planning ? {
    stops: stops.flatMap(stop => {
      const target = durableTarget(stop.target)
      return target ? [{ id: routePointKey(target.point), target, visits: stop.visits.map(({ visit }) => routeVisit(visit)) }] : []
    }),
    pending: selected.filter(item => decisions[item.key]?.state !== 'confirmed').map(routeVisit),
  } : null

  return (
    <>
      <section hidden={!active || planning} aria-labelledby="address-review-title" className="space-y-4">
        <header className="rounded-[24px] border border-slate-200 bg-gradient-to-br from-white via-white to-teal-50 p-4 shadow-sm sm:p-6">
          <Button type="button" variant="ghost" size="sm" onClick={onBack} className="-ml-3 gap-2">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Volver a la selección
          </Button>
          <h2 ref={heading} id="address-review-title" tabIndex={-1} className="mt-2 scroll-mt-24 text-xl font-semibold text-slate-950">Revisar direcciones</h2>
          <p className="mt-1 text-sm text-slate-600">Confirma un destino por visita. Puedes dejar pendientes las direcciones que necesiten más información.</p>
        </header>

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            {selected.map(item => <ReviewVisit
              key={item.key}
              item={item}
              decision={decisions[item.key]}
              lookupAddress={lookupAddress}
              onDecision={decision => setDecisions(previous => ({ ...previous, [item.key]: decision }))}
            />)}
          </div>
          <aside aria-labelledby="confirmed-stops" className="rounded-[24px] border border-teal-200 bg-gradient-to-br from-teal-50 to-emerald-50 p-4 shadow-sm shadow-teal-950/5 sm:p-5 lg:sticky lg:top-20">
            <div className="flex items-center gap-2">
              <MapPin aria-hidden="true" className="h-5 w-5 text-teal-800" />
              <h3 id="confirmed-stops" className="font-semibold text-slate-950">Paradas confirmadas</h3>
            </div>
            <p role="status" className="mt-2 text-sm text-teal-900">
              {stops.length} {stops.length === 1 ? 'parada' : 'paradas'} · {readyVisits} {readyVisits === 1 ? 'visita' : 'visitas'} · {pending} {pending === 1 ? 'pendiente' : 'pendientes'} · {unreviewed} por revisar
            </p>
            {stops.length > 0 && (
              <div className="mt-3">
                <Button type="button" onClick={() => setPlanning(true)}>Planificar ruta</Button>
                {unreviewed > 0 && <p className="mt-2 text-sm text-teal-950">Las visitas sin destino confirmado quedarán pendientes.</p>}
              </div>
            )}
            {stops.length === 0 ? <p className="mt-3 text-sm text-slate-600">Los destinos que confirmes aparecerán aquí.</p> : (
              <ol className="mt-4 space-y-3">
                {stops.map(stop => <li key={stop.id} className="rounded-xl border border-teal-100 bg-white p-3">
                  <div className="flex flex-wrap items-start justify-between gap-1">
                    <p className="min-w-0 break-words text-sm font-semibold text-slate-950">{stop.target.label}</p>
                    {stop.target.source === 'google_maps' && <MapsAttribution />}
                  </div>
                  <ul className="mt-2 space-y-2">
                    {stop.visits.map(({ visit: item, target }) => <li key={item.key} className="border-t border-slate-100 pt-2 text-sm text-slate-700">
                      <p className="font-medium">{item.visit.nombre ?? 'Por identificar'} · ROL {item.rol}</p>
                      <p><OriginalAddress visit={item.visit} /></p>
                      {target.kind === 'reference' && <p className="break-words">Punto de referencia · {target.label}</p>}
                    </li>)}
                  </ul>
                </li>)}
              </ol>
            )}
          </aside>
        </div>
      </section>
      {draft && <RoutePlanner context={planningContext} draft={draft} onBack={() => setPlanning(false)} />}
    </>
  )
}
