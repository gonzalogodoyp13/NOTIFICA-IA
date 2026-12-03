'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Check, ChevronDown, MapPin, Settings2 } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { fieldDirectionsUrl, hasFieldWork, nextFieldStop, type FieldAction, type FieldRoute, type FieldStop, type FieldVisit } from '@/lib/ruta-del-dia/fieldRoute'
import { visitKey } from '@/lib/ruta-del-dia/routePlan'

type RouteCommand =
  | { action: 'skip' | 'resume'; stopId: string }
  | { action: 'start' | 'record'; diligenciaId: string; candidateId: string }

function visitStatus(visit: FieldVisit, skipped: boolean) {
  if (visit.state === 'recorded') return visit.negativeSearch ? 'Búsqueda negativa registrada' : 'Visita registrada'
  if (visit.state === 'unavailable') return 'Requiere revisión'
  if (skipped) return 'Pendiente · parada omitida'
  if (visit.executionSaved) return 'Fecha de ejecución guardada'
  return visit.state === 'started' ? 'Visita iniciada' : 'Pendiente'
}

function VisitRow({ visit, skipped, deferred, busy, onAction }: {
  visit: FieldVisit
  skipped: boolean
  deferred?: boolean
  busy: boolean
  onAction: (action: RouteCommand) => void
}) {
  const ref = { diligenciaId: visit.diligenciaId, candidateId: visit.candidateId }
  const recorded = visit.state === 'recorded'
  return (
    <li className="min-w-0 rounded-xl border border-slate-200 bg-white px-3.5 py-3.5 sm:px-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="min-w-0 break-words font-semibold text-slate-950">{visit.name ?? 'Por identificar'}</p>
        <span className={'inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium ' + (recorded ? 'bg-teal-100 text-teal-950' : 'bg-slate-100 text-slate-700')}>
          {recorded && <Check aria-hidden="true" className="h-3.5 w-3.5" />}
          {visitStatus(visit, skipped)}
        </span>
      </div>
      <p className="mt-1 break-words text-xs font-medium text-slate-600">ROL {visit.rol}</p>
      <p className="mt-2 text-xs font-medium text-slate-600">Dirección de la demanda</p>
      <p className="mt-0.5 whitespace-pre-line break-words text-sm text-slate-800">
        {visit.address ?? 'Sin dirección registrada'}{visit.comuna && ' · ' + visit.comuna}
      </p>
      {visit.issue && <p className="mt-2 text-sm text-amber-900">{visit.issue}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {(!(skipped || deferred) && visit.canStart) && (
          <Button type="button" size="sm" disabled={busy} onClick={() => onAction({ action: 'start', ...ref })}>
            {visit.executionSaved ? 'Abrir ejecución' : 'Iniciar visita'}
          </Button>
        )}
        {(!(skipped || deferred) && visit.canRecord) && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onAction({ action: 'record', ...ref })}>
            Confirmar visita realizada
          </Button>
        )}
        {visit.workflowHref && (recorded || (visit.state === 'started' && !skipped && !deferred)) ? (
          <a href={visit.workflowHref} className={buttonVariants({ size: 'sm', variant: recorded ? 'outline' : 'default' })}>
            {recorded ? 'Continuar documentación' : 'Continuar visita'}
          </a>
        ) : visit.caseHref && (recorded || visit.issue || deferred) ? (
          <a href={visit.caseHref} className="inline-flex min-h-9 items-center rounded text-sm font-medium text-blue-800 underline-offset-4 hover:underline">
            Abrir diligencia
          </a>
        ) : null}
      </div>
    </li>
  )
}

function StopDetails({ stop, busy, onAction }: {
  stop: FieldStop
  busy: boolean
  onAction: (action: RouteCommand) => void
}) {
  const work = hasFieldWork(stop)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="mb-0.5 text-xs font-medium text-teal-900">{stop.target.kind === 'reference' ? 'Punto de referencia' : 'Destino confirmado'}</p>
          <p className="break-words font-semibold text-slate-950">{stop.target.label}</p>
        </div>
        {work && !stop.skipped && (
          <a href={fieldDirectionsUrl(stop.target)} target="_blank" rel="noopener noreferrer"
            aria-label={'Ir a ' + stop.target.label + ' en Google Maps'}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-teal-800 px-5 text-sm font-semibold text-white hover:bg-teal-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2">
            <MapPin aria-hidden="true" className="h-4 w-4" /> Ir <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </a>
        )}
      </div>
      <ul className="space-y-2">
        {stop.visits.map(visit => <VisitRow key={visitKey(visit)} visit={visit} skipped={stop.skipped} busy={busy} onAction={onAction} />)}
      </ul>
      {work && (
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() =>
          onAction({ action: stop.skipped ? 'resume' : 'skip', stopId: stop.id })
        }>
          {stop.skipped ? 'Reincorporar parada' : 'Omitir parada'}
        </Button>
      )}
    </div>
  )
}

export default function FieldRouteView({ route: loadedRoute }: { route: FieldRoute }) {
  const router = useRouter()
  const [updatedRoute, setUpdatedRoute] = useState<FieldRoute | null>(null)
  const route = updatedRoute?.date === loadedRoute.date && updatedRoute.revision > loadedRoute.revision ? updatedRoute : loadedRoute
  const [sending, setSending] = useState(false)
  const [refreshing, startRefresh] = useTransition()
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const heading = useRef<HTMLElement>(null)
  const focusAfterAction = useRef(false)
  const busy = sending || refreshing
  const next = nextFieldStop(route.stops)
  const otherStops = route.stops.filter(stop => stop !== next)
  const allVisits = [...route.stops.flatMap(stop => stop.visits), ...route.pending]
  const outsidePending = route.pending.filter(visit => visit.state !== 'recorded')
  const recorded = allVisits.filter(visit => visit.state === 'recorded').length
  const nextIndex = next ? route.stops.indexOf(next) + 1 : null

  useEffect(() => {
    function foreground() {
      if (document.visibilityState === 'visible') router.refresh()
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) router.refresh()
    }
    document.addEventListener('visibilitychange', foreground)
    window.addEventListener('pageshow', restored)
    return () => {
      document.removeEventListener('visibilitychange', foreground)
      window.removeEventListener('pageshow', restored)
    }
  }, [router])

  useEffect(() => {
    if (!focusAfterAction.current) return
    focusAfterAction.current = false
    heading.current?.focus()
  }, [route.revision])

  async function sendAction(command: RouteCommand) {
    if (busy) return
    setSending(true)
    setMessage(null)
    try {
      const action: FieldAction = { ...command, date: route.date, revision: route.revision }
      const response = await fetch('/api/ruta-del-dia/field', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
        signal: AbortSignal.timeout(40000),
      })
      const payload: { data?: { href?: string; route?: FieldRoute }; error?: { message?: string } } = await response.json()
      if (!response.ok) {
        setMessage({ error: true, text: payload.error?.message ?? 'No se pudo actualizar la ruta.' })
        if (response.status === 409) startRefresh(() => router.refresh())
        return
      }

      if (payload.data?.href?.startsWith('/roles/')) {
        window.location.assign(payload.data.href)
        return
      }
      const text = command.action === 'skip' ? 'Parada omitida. Sus visitas sin registrar siguen pendientes.'
        : command.action === 'resume' ? 'Parada reincorporada a la ruta.'
          : 'Visita registrada en la ruta.'
      focusAfterAction.current = true
      setMessage({ text, error: false })
      if (payload.data?.route && payload.data.route.revision > route.revision) setUpdatedRoute(payload.data.route)
      else startRefresh(() => router.refresh())
    } catch {
      setMessage({ error: true, text: 'No pudimos confirmar el cambio. Actualizamos la ruta para que puedas comprobarlo.' })
      startRefresh(() => router.refresh())
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-4" aria-label="Ruta en terreno">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white/90 px-4 py-2.5 shadow-sm">
        <p className="text-sm font-semibold text-teal-900">{recorded} de {allVisits.length} visitas registradas</p>
        <Link href="/ruta-del-dia?modo=plan" prefetch={false} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50">
          <Settings2 aria-hidden="true" className="h-4 w-4" /> Editar planificación
        </Link>
      </div>
      {message && (
        <p role={message.error ? 'alert' : 'status'} className={'rounded-xl border px-4 py-3 text-sm ' + (message.error ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-teal-200 bg-teal-50 text-teal-950')}>
          {message.text}
        </p>
      )}

      <section ref={heading} tabIndex={-1} aria-labelledby="next-route-stop" className="scroll-mt-20 overflow-hidden rounded-[22px] border border-teal-200 bg-gradient-to-br from-teal-50 to-emerald-50 shadow-sm shadow-teal-950/10 outline-none">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-slate-900 to-teal-900 px-4 py-3 sm:px-5">
          <h2 id="next-route-stop" className="text-lg font-semibold tracking-tight text-white">
            {next ? 'Próxima parada' : allVisits.length === recorded ? 'Ruta completada' : 'Visitas pendientes'}
          </h2>
          {nextIndex && <span className="rounded-full border border-teal-200/25 bg-teal-200/[0.15] px-2.5 py-1 text-xs font-semibold text-teal-50">Parada {nextIndex} de {route.stops.length}</span>}
        </div>
        <div className="p-4 sm:p-5">
          {next ? <StopDetails stop={next} busy={busy} onAction={sendAction} /> : (
            <p className="text-sm text-teal-950">
              {allVisits.length === recorded ? 'Todas las visitas de esta ruta tienen una ejecución registrada.' : 'Puedes reincorporar las paradas omitidas o revisar las visitas que siguen pendientes.'}
            </p>
          )}
        </div>
      </section>

      {otherStops.length > 0 && (
        <section aria-labelledby="field-other-stops" className="space-y-2">
          <h2 id="field-other-stops" className="px-1 text-sm font-semibold text-slate-800">Otras paradas</h2>
          {otherStops.map(stop => {
            const completed = stop.visits.every(visit => visit.state === 'recorded')
            const position = route.stops.indexOf(stop) + 1
            return (
              <details key={stop.id} className="group rounded-2xl border border-slate-200 bg-white shadow-sm">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm hover:bg-slate-50 group-open:rounded-b-none group-open:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 break-words"><span className="font-semibold text-slate-950">Parada {position}</span> · {stop.target.label}</span>
                  <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-slate-700">
                    {completed ? 'Registrada' : stop.skipped ? 'Omitida' : hasFieldWork(stop) ? 'Pendiente' : 'Por revisar'}
                    <ChevronDown aria-hidden="true" className="h-4 w-4 group-open:rotate-180" />
                  </span>
                </summary>
                <div className="border-t border-slate-100 p-4"><StopDetails stop={stop} busy={busy} onAction={sendAction} /></div>
              </details>
            )
          })}
        </section>
      )}

      {outsidePending.length > 0 && (
        <section aria-labelledby="field-deferred-visits" className="rounded-2xl border border-slate-200 bg-slate-100/80 p-4">
          <h2 id="field-deferred-visits" className="mb-3 font-semibold text-slate-950">Visitas pendientes fuera del recorrido</h2>
          <ul className="space-y-2">
            {outsidePending.map(visit => <VisitRow key={visitKey(visit)} visit={visit} skipped={false} deferred busy={busy} onAction={sendAction} />)}
          </ul>
        </section>
      )}
    </section>
  )
}
