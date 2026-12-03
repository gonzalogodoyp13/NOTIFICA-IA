'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowUp, LocateFixed, MapPin } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { mapsSearchUrl, type Coordinates } from '@/lib/ruta-del-dia/addresses'
import RouteMapPreview from './RouteMapPreview'
import {
  applyStopOrder, enforceFixedStops, MAX_ROUTE_STOPS, visitKey,
  type DriveEstimate, type OptimizationResult, type PlannedStop, type RouteFinish,
  type RouteMode, type RouteSettings, type RouteStart, type RouteVisit, type SavedRoute,
} from '@/lib/ruta-del-dia/routePlan'

export type PlanningContext = {
  date: string
  office: { address: string | null; confirmed: boolean }
  staticMapEnabled?: boolean
}

const kilometres = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 })

function formatEstimate(estimate: DriveEstimate) {
  const minutes = Math.round(estimate.durationSeconds / 60)
  const duration = minutes >= 60 ? Math.floor(minutes / 60) + ' h ' + minutes % 60 + ' min' : minutes + ' min'
  return duration + ' · ' + kilometres.format(estimate.distanceMeters / 1000) + ' km'
}

function visitAddress(visit: RouteVisit) {
  return [visit.address, visit.comuna].filter(Boolean).join(' · ') || 'Sin dirección registrada'
}

function firstDriveUrl(start: string, stop: PlannedStop) {
  const point = stop.target.point
  const params = new URLSearchParams({
    api: '1', origin: start, travelmode: 'driving',
    destination: 'placeId' in point ? stop.target.label : [point.coordinates.latitude, point.coordinates.longitude].join(','),
  })
  if ('placeId' in point) params.set('destination_place_id', point.placeId)
  return 'https://www.google.com/maps/dir/?' + params
}

function SelectField({ children, ...props }: React.ComponentProps<'select'>) {
  return <select {...props} className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">{children}</select>
}

export default function RoutePlanner({ context, draft, saved, onBack }: {
  context: PlanningContext
  draft?: { stops: PlannedStop[]; pending: RouteVisit[] }
  saved?: SavedRoute
  onBack?: () => void
}) {
  const initial = saved?.plan
  const initialStart = initial?.start
  const initialFinish = initial?.finish
  const [revision, setRevision] = useState(saved?.revision ?? null)
  const [mode, setMode] = useState<RouteMode>(initial?.mode ?? 'fixed')
  const [startKind, setStartKind] = useState<RouteStart['kind']>(initialStart?.kind ?? (context.office.address ? 'office' : 'manual'))
  const [officeAddress, setOfficeAddress] = useState(initialStart?.kind === 'office' ? initialStart.address : context.office.address ?? '')
  const [officeConfirmed, setOfficeConfirmed] = useState(initialStart?.kind === 'office' || context.office.confirmed)
  const [manualStart, setManualStart] = useState(initialStart?.kind === 'manual' ? initialStart.address : '')
  const [location, setLocation] = useState<Coordinates | null>(initialStart?.kind === 'location' ? initialStart.coordinates : null)
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState<string | null>(null)
  const [finishKind, setFinishKind] = useState<RouteFinish['kind']>(initialFinish?.kind ?? 'start')
  const [manualEnd, setManualEnd] = useState(initialFinish?.kind === 'manual' ? initialFinish.address : '')
  const [lastStopId, setLastStopId] = useState(initialFinish?.kind === 'stop' ? initialFinish.stopId : '')
  const [firstStopId, setFirstStopId] = useState(initial?.firstStopId ?? null)
  const [stops, setStops] = useState(initial?.stops ?? draft?.stops ?? [])
  const [pending, setPending] = useState(initial?.pending ?? draft?.pending ?? [])
  const [optimization, setOptimization] = useState<OptimizationResult | null>(null)
  const [firstLeg, setFirstLeg] = useState<DriveEstimate | null>(null)
  const [busy, setBusy] = useState<'optimize' | 'save' | null>(null)
  const [saveMessage, setSaveMessage] = useState<{ error: boolean; text: string } | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    heading.current?.focus()
  }, [])

  const useOffice = mode === 'farthest' || startKind === 'office'
  const start: RouteStart | null = useOffice
    ? officeConfirmed && officeAddress.trim().length >= 3 ? { kind: 'office', address: officeAddress.trim() } : null
    : startKind === 'location'
      ? location ? { kind: 'location', coordinates: location } : null
      : manualStart.trim().length >= 3 ? { kind: 'manual', address: manualStart.trim() } : null

  const finish: RouteFinish = mode === 'farthest' || finishKind === 'start' ? { kind: 'start' }
    : finishKind === 'manual' ? { kind: 'manual', address: manualEnd.trim() }
      : { kind: 'stop', stopId: lastStopId }
  const lastStop = finish.kind === 'stop' ? stops.find(stop => stop.id === finish.stopId) : null
  const firstStop = mode === 'farthest' ? stops.find(stop => stop.id === firstStopId) : null
  const ordered = enforceFixedStops(stops, firstStop?.id ?? null, finish)
  const settings: RouteSettings | null = start && (finish.kind !== 'manual' || finish.address.length >= 3) &&
    (finish.kind !== 'stop' || lastStop) ? { mode, start, finish } : null
  const canOptimize = !!settings && stops.length > 0 && stops.length <= MAX_ROUTE_STOPS
  const requestBody = canOptimize && settings
    ? JSON.stringify({ ...settings, stops: ordered.map(stop => ({ id: stop.id, point: stop.target.point })) })
    : null
  const canSave = canOptimize && (mode === 'fixed' || (!!firstStop && optimization?.status !== 'unreachable'))
  const matrixStops = optimization?.status === 'unreachable' ? optimization.stopIds : []

  function resetPreview() {
    setOptimization(null)
    setFirstStopId(null)
    setFirstLeg(null)
    setSaveMessage(null)
  }

  function readLocation() {
    if (!navigator.geolocation) {
      setLocationError('El dispositivo no comparte su ubicación. Elige Otra dirección.')
      return
    }
    setLocating(true)
    setLocationError(null)
    navigator.geolocation.getCurrentPosition(position => {
      const { latitude, longitude } = position.coords
      setLocation({ latitude, longitude })
      setLocating(false)
      resetPreview()
    }, () => {
      setLocationError('No pudimos obtener tu ubicación. Puedes reintentar o elegir Otra dirección.')
      setLocating(false)
    }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 })
  }

  function deferStops(ids: string[]) {
    const removed = new Set(ids)
    const visits = stops.filter(stop => removed.has(stop.id)).flatMap(stop => stop.visits)
    setPending(previous => [...previous, ...visits])
    setStops(ordered.filter(stop => !removed.has(stop.id)))
    if (removed.has(lastStopId)) {
      setFinishKind('start')
      setLastStopId('')
    }
    resetPreview()
  }

  function move(index: number, offset: number) {
    const next = [...ordered]
    const target = index + offset
    if (target < 0 || target >= next.length || next[target] === firstStop || next[target] === lastStop ||
      next[index] === firstStop || next[index] === lastStop) return
    const current = next[index]
    next[index] = next[target]
    next[target] = current
    setStops(next)
    setSaveMessage(null)
    if (optimization?.status === 'ready') {
      // The first office leg still applies, but the total estimate was for the previous order.
      setOptimization(null)
    }
  }

  async function optimize() {
    if (!requestBody || busy) return
    setBusy('optimize')
    setSaveMessage(null)
    try {
      const response = await fetch('/api/ruta-del-dia/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
        signal: AbortSignal.timeout(21000),
      })
      const payload: { data?: OptimizationResult } = response.ok ? await response.json() : {}
      const result = payload.data ?? { status: 'unavailable' }
      if (result.status === 'ready') {
        const next = applyStopOrder(ordered, result.stopIds)
        if (!next) {
          setOptimization({ status: 'unavailable' })
          return
        }
        setStops(next)
        setFirstStopId(mode === 'farthest' ? next[0].id : null)
        setFirstLeg(result.firstLeg ?? null)
      }
      setOptimization(result)
    } catch {
      setOptimization({ status: 'unavailable' })
    } finally {
      setBusy(null)
    }
  }

  async function save() {
    if (!settings || !canSave || busy) return
    setBusy('save')
    setSaveMessage(null)
    const refs = (visits: RouteVisit[]) => visits.map(({ diligenciaId, candidateId }) => ({ diligenciaId, candidateId }))
    try {
      const response = await fetch('/api/ruta-del-dia/plan', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...settings,
          date: context.date,
          expectedRevision: revision,
          firstStopId: firstStop?.id ?? null,
          stops: ordered.map(stop => ({ ...stop, visits: refs(stop.visits) })),
          pending: refs(pending),
        }),
        signal: AbortSignal.timeout(15000),
      })
      const payload: { data?: SavedRoute; error?: { message?: string; fields?: Record<string, string[]> } } = await response.json()
      if (!response.ok || !payload.data) {
        const fieldMessage = Object.values(payload.error?.fields ?? {}).flat()[0]
        setSaveMessage({ error: true, text: fieldMessage ?? payload.error?.message ?? 'No se pudo guardar la ruta.' })
        return
      }
      const { plan } = payload.data
      setRevision(payload.data.revision)
      setStops(plan.stops)
      setPending(plan.pending)
      setSaveMessage({ error: false, text: 'Ruta guardada. Puedes abrirla desde otro dispositivo con tu cuenta.' })
    } catch {
      setSaveMessage({ error: true, text: 'No pudimos confirmar si la ruta se guardó. Puedes volver a intentar.' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-labelledby="route-plan-title" className="space-y-4">
      <header className="rounded-[24px] border border-slate-200 bg-gradient-to-br from-white via-white to-teal-50 p-4 shadow-sm sm:p-6">
        {onBack && revision === null && (
          <Button type="button" variant="ghost" size="sm" className="-ml-3 mb-2 gap-2" disabled={!!busy} onClick={onBack}>
            <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Volver a las direcciones
          </Button>
        )}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 ref={heading} tabIndex={-1} id="route-plan-title" className="scroll-mt-24 text-xl font-semibold text-slate-950">{revision !== null ? 'Ruta guardada' : 'Planificar ruta'}</h2>
          <p className="text-sm font-semibold text-teal-900">{ordered.length} {ordered.length === 1 ? 'parada' : 'paradas'} · {pending.length} {pending.length === 1 ? 'visita pendiente' : 'visitas pendientes'}</p>
        </div>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        {ordered.length > 0 && ordered.length <= MAX_ROUTE_STOPS && (
          <div className="lg:col-start-2 lg:row-start-1">
            <RouteMapPreview
              configured={!!context.staticMapEnabled}
              request={locating ? null : requestBody}
              optimizedUrl={optimization?.status === 'ready' ? optimization.mapUrl : undefined}
              optimizing={busy === 'optimize'}
            />
          </div>
        )}
        <div className="space-y-4 lg:sticky lg:top-20 lg:col-start-1 lg:row-start-1 lg:row-span-2">
          <fieldset disabled={!!busy} className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-slate-100/80 p-4 shadow-sm sm:p-5">
            <legend className="sr-only">Configurar salida y llegada</legend>
            <div>
              <label className="field-label" htmlFor="route-mode">Modo de planificación</label>
              <SelectField id="route-mode" value={mode} onChange={event => { setMode(event.target.value as RouteMode); resetPreview() }}>
                <option value="fixed">Salida y llegada fijas</option>
                <option value="farthest">Parada más lejana y vuelta a la oficina</option>
              </SelectField>
              {mode === 'farthest' && (
                <p className="mt-2 text-sm text-slate-600">Se compara el tiempo de manejo desde la oficina a cada parada. Google calcula un tramo por parada para esta comparación, además de la ruta de regreso.</p>
              )}
            </div>

            {mode === 'fixed' && (
              <div>
                <label className="field-label" htmlFor="route-start">Salida</label>
                <SelectField id="route-start" value={startKind} onChange={event => { setStartKind(event.target.value as RouteStart['kind']); resetPreview() }}>
                  <option value="office">Desde la oficina</option>
                  <option value="location">Mi ubicación</option>
                  <option value="manual">Otra dirección</option>
                </SelectField>
              </div>
            )}
            {useOffice ? (
              <div className="space-y-2">
                <label className="field-label" htmlFor="route-office-address">Dirección de la oficina</label>
                <Input id="route-office-address" maxLength={350} value={officeAddress} onChange={event => {
                  setOfficeAddress(event.target.value)
                  setOfficeConfirmed(false)
                  resetPreview()
                }} />
                <label className="flex items-center gap-2 text-sm text-slate-800">
                  <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={officeConfirmed} disabled={officeAddress.trim().length < 3} onChange={event => {
                    setOfficeConfirmed(event.target.checked)
                    resetPreview()
                  }} />
                  Confirmo la dirección de salida de la oficina
                </label>
              </div>
            ) : startKind === 'manual' ? (
              <div>
                <label className="field-label" htmlFor="route-manual-address">Dirección de salida</label>
                {!context.office.address && <p className="mb-2 text-sm text-slate-600">Tu oficina no tiene una dirección registrada. Ingresa un punto de salida.</p>}
                <Input id="route-manual-address" maxLength={350} value={manualStart} onChange={event => { setManualStart(event.target.value); resetPreview() }} />
              </div>
            ) : (
              <div className="space-y-2">
                <Button type="button" variant="outline" className="gap-2" disabled={locating} onClick={readLocation}>
                  <LocateFixed aria-hidden="true" className="h-4 w-4" />
                  {locating ? 'Buscando ubicación…' : location ? 'Actualizar mi ubicación' : 'Usar mi ubicación'}
                </Button>
                {location && <p className="text-sm text-teal-900">Ubicación de salida registrada.</p>}
                {locationError && <p role="status" className="text-sm text-amber-950">{locationError}</p>}
              </div>
            )}

            {mode === 'fixed' && (
              <>
                <div>
                  <label className="field-label" htmlFor="route-finish">Llegada</label>
                  <SelectField id="route-finish" value={finishKind} onChange={event => {
                    const kind = event.target.value as RouteFinish['kind']
                    setFinishKind(kind)
                    if (kind === 'stop' && !stops.some(stop => stop.id === lastStopId)) setLastStopId(ordered.at(-1)?.id ?? '')
                    resetPreview()
                  }}>
                    <option value="start">Volver al punto de salida</option>
                    <option value="stop">Terminar en una de las paradas</option>
                    <option value="manual">Otra dirección</option>
                  </SelectField>
                </div>
                {finishKind === 'stop' && (
                  <div>
                    <label className="field-label" htmlFor="route-last">Parada final</label>
                    <SelectField id="route-last" value={lastStopId} onChange={event => { setLastStopId(event.target.value); resetPreview() }}>
                      <option value="">Elige una parada</option>
                      {stops.map(stop => <option key={stop.id} value={stop.id}>{stop.target.label}</option>)}
                    </SelectField>
                  </div>
                )}
                {finishKind === 'manual' && (
                  <div>
                    <label className="field-label" htmlFor="route-finish-address">Dirección de llegada</label>
                    <Input id="route-finish-address" maxLength={350} value={manualEnd} onChange={event => { setManualEnd(event.target.value); resetPreview() }} />
                  </div>
                )}
              </>
            )}

            {ordered.length > MAX_ROUTE_STOPS && <p className="text-sm text-amber-950">Deja algunas visitas pendientes para planificar hasta {MAX_ROUTE_STOPS} paradas.</p>}

            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={!canOptimize || !!busy || locating} onClick={optimize}>{busy === 'optimize' ? 'Optimizando…' : 'Optimizar ruta'}</Button>
              <Button type="button" variant="outline" disabled={!canSave || !!busy || locating} onClick={save}>{busy === 'save' ? 'Guardando…' : 'Guardar ruta'}</Button>
              {revision !== null && <a href="/ruta-del-dia" className={buttonVariants({ variant: 'ghost' })}>Abrir ruta en terreno</a>}
            </div>
            {saveMessage && <p role={saveMessage.error ? 'alert' : 'status'} className={saveMessage.error ? 'text-sm text-rose-800' : 'text-sm text-teal-900'}>{saveMessage.text}</p>}
          </fieldset>

          {optimization?.status === 'ready' && (
            <div role="status" className="rounded-2xl border border-teal-200 bg-teal-50 p-4 text-sm text-teal-950">
              <p className="font-semibold">Estimación total de manejo</p>
              <p>{formatEstimate(optimization.estimate)} <span translate="no" className="ml-2 whitespace-nowrap text-slate-700">Google Maps</span></p>
            </div>
          )}
          {(optimization?.status === 'unavailable' || optimization?.status === 'route_not_found') && (
            <p role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              {optimization.status === 'route_not_found' ? 'Google no encontró un recorrido con estos destinos. Revisa los puntos o vuelve a intentar.' : 'La optimización no está disponible por ahora. Tu selección y el orden actual se conservan. Puedes reintentar.'}
            </p>
          )}
          {matrixStops.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              <p role="status">Google no encontró un recorrido en auto desde la oficina a {matrixStops.length === 1 ? 'una parada' : matrixStops.length + ' paradas'}.</p>
              <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={() => deferStops(matrixStops)}>Dejar esas visitas pendientes</Button>
            </div>
          )}
        </div>

        <div className="space-y-4 lg:col-start-2">
          <section aria-labelledby="route-stop-order" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h3 id="route-stop-order" className="font-semibold text-slate-950">Orden de paradas</h3>
            {firstStop && start?.kind === 'office' && (
              <div className="mt-3 rounded-xl border border-teal-100 bg-teal-50 p-3 text-sm text-teal-950">
                <p className="font-semibold">Primer tramo desde la oficina</p>
                {firstLeg && <p>{formatEstimate(firstLeg)} <span translate="no" className="ml-2 whitespace-nowrap text-slate-700">Google Maps</span></p>}
                <a href={firstDriveUrl(start.address, firstStop)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">Ver el primer tramo en Google Maps</a>
              </div>
            )}
            {ordered.length === 0 && <p className="mt-3 text-sm text-slate-600">No quedan paradas en la ruta. Las visitas siguen pendientes.</p>}
            <ol className="mt-3 space-y-2">
              {ordered.map((stop, index) => {
                const fixed = stop === firstStop || stop === lastStop
                return (
                  <li key={stop.id} className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-900">{index + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <p className="min-w-0 break-words text-sm font-semibold text-slate-950">{stop.target.label}</p>
                        {fixed && <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-900">{stop === firstStop ? 'Primera parada fija' : 'Llegada fija'}</span>}
                      </div>
                      {stop.target.kind === 'reference' && <p className="mt-0.5 text-xs font-medium text-slate-600">Punto de referencia</p>}
                      {matrixStops.includes(stop.id) && <p className="mt-1 text-sm text-amber-950">Sin recorrido en auto desde la oficina.</p>}
                      <ul className="mt-2 space-y-2 text-sm text-slate-700">
                        {stop.visits.map(visit => <li key={visitKey(visit)}><span className="font-medium">{visit.name ?? 'Por identificar'} · ROL {visit.rol}</span><br /><span className="break-words">{visitAddress(visit)}</span></li>)}
                      </ul>
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        <a href={mapsSearchUrl(stop.target.label, stop.target.point)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-blue-800 underline underline-offset-4">
                          <MapPin aria-hidden="true" className="h-3.5 w-3.5" /> Ver destino en Google Maps
                        </a>
                        <Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={() => deferStops([stop.id])}>Dejar pendiente</Button>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col gap-1">
                      <Button type="button" variant="outline" size="sm" className="px-2" aria-label={'Subir parada ' + (index + 1)} disabled={!!busy || fixed || index === 0 || ordered[index - 1] === firstStop} onClick={() => move(index, -1)}>
                        <ArrowUp aria-hidden="true" className="h-4 w-4" />
                      </Button>
                      <Button type="button" variant="outline" size="sm" className="px-2" aria-label={'Bajar parada ' + (index + 1)} disabled={!!busy || fixed || index === ordered.length - 1 || ordered[index + 1] === lastStop} onClick={() => move(index, 1)}>
                        <ArrowDown aria-hidden="true" className="h-4 w-4" />
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ol>
          </section>

          {pending.length > 0 && (
            <section aria-labelledby="route-pending" className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
              <h3 id="route-pending" className="font-semibold text-slate-950">Visitas pendientes</h3>
              <ul className="mt-3 divide-y divide-slate-200 text-sm text-slate-700">
                {pending.map(visit => <li key={visitKey(visit)} className="py-2"><span className="font-medium">{visit.name ?? 'Por identificar'} · ROL {visit.rol}</span><br /><span className="break-words">{visitAddress(visit)}</span></li>)}
              </ul>
            </section>
          )}
        </div>
      </div>
    </section>
  )
}
