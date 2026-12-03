'use client'

import { MapPin, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import AddressReview from './AddressReview'
import type { PlanningContext } from './RoutePlanner'
import { Input } from '@/components/ui/input'
import { DASHBOARD_TIMEZONE } from '@/lib/dashboard/time'
import type { VisitGroup } from '@/lib/ruta-del-dia/candidates'

const dateFormat = new Intl.DateTimeFormat('es-CL', { dateStyle: 'medium', timeZone: DASHBOARD_TIMEZONE })

function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

export default function VisitPicker({ groups, planningContext }: { groups: VisitGroup[]; planningContext: PlanningContext }) {
  const [stage, setStage] = useState<'initial' | 'review' | 'selection'>('initial')
  const [search, setSearch] = useState('')
  const [comunaId, setComunaId] = useState('')
  const [selected, setSelected] = useState(() => new Set<string>())

  const comunas = useMemo(() => {
    const options = new Map<number, string>()
    for (const group of groups) {
      for (const { comuna } of group.visits) {
        if (comuna) options.set(comuna.id, comuna.nombre)
      }
    }
    return [...options].sort(([, left], [, right]) => left.localeCompare(right, 'es-CL'))
  }, [groups])

  const visibleGroups = useMemo(() => {
    const query = normalizeSearch(search)
    return groups.flatMap(group => {
      const matchesRol = normalizeSearch(group.rol).includes(query)
      const visits = group.visits.filter(visit => (
        (!comunaId || (comunaId === 'missing' ? !visit.comuna : String(visit.comuna?.id) === comunaId)) &&
        (matchesRol || normalizeSearch(visit.nombre ?? '').includes(query))
      ))
      return visits.length ? [{ ...group, visits }] : []
    })
  }, [comunaId, groups, search])

  const selectedVisits = useMemo(() => groups.flatMap(group => group.visits.flatMap(visit => {
    const key = `${group.diligenciaId}:${visit.id}`
    return selected.has(key) ? [{ key, diligenciaId: group.diligenciaId, rolId: group.rolId, rol: group.rol, visit }] : []
  })), [groups, selected])

  function toggleVisit(key: string) {
    setSelected(previous => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (groups.length === 0) {
    return <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">No hay visitas pendientes en tu oficina.</p>
  }

  return (
    <>
      <section hidden={stage === 'review'} aria-labelledby="visitas-pendientes" className="space-y-4">
        <div className="rounded-[24px] border border-slate-200 bg-gradient-to-br from-white via-white to-teal-50 p-4 shadow-sm sm:p-6">
          <h2 id="visitas-pendientes" className="text-lg font-semibold text-slate-950">Visitas pendientes</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div>
              <label htmlFor="visit-search" className="field-label">Buscar por ROL o nombre</label>
              <div className="relative">
                <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-500" />
                <Input id="visit-search" type="search" className="h-11 rounded-xl pl-10" value={search} onChange={event => setSearch(event.target.value)} />
              </div>
            </div>
            <div>
              <label htmlFor="visit-comuna" className="field-label">Comuna</label>
              <select
                id="visit-comuna"
                value={comunaId}
                onChange={event => setComunaId(event.target.value)}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <option value="">Todas las comunas</option>
                {comunas.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                <option value="missing">Sin comuna registrada</option>
              </select>
            </div>
          </div>
        </div>

        <div className="sticky top-16 z-10 flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50 to-emerald-50 px-4 py-2 text-sm text-teal-950 shadow-sm shadow-teal-950/5 sm:px-6">
          <p role="status" className="font-semibold">
            {selected.size === 1 ? '1 visita seleccionada' : `${selected.size} visitas seleccionadas`}
          </p>
          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Limpiar selección</Button>
              <Button id="review-visits" type="button" size="sm" onClick={() => setStage('review')}>Revisar direcciones</Button>
            </div>
          )}
        </div>

        {visibleGroups.length === 0 && (
          <p role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">No hay visitas que coincidan con los filtros.</p>
        )}

        {visibleGroups.map(group => (
          <section
            key={group.diligenciaId}
            aria-labelledby={`diligencia-${group.diligenciaId}`}
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-slate-200 bg-gradient-to-r from-slate-100 to-slate-50 px-4 py-3 sm:px-6">
              <h3 id={`diligencia-${group.diligenciaId}`} className="break-words font-semibold text-slate-950">ROL {group.rol}</h3>
              <p className="text-sm text-slate-600">{group.tipo} · <time dateTime={group.fecha}>{dateFormat.format(new Date(group.fecha))}</time></p>
            </div>
            <ul className="divide-y divide-slate-100">
              {group.visits.map(visit => {
                const key = `${group.diligenciaId}:${visit.id}`
                const needsReview = !visit.direccion || !visit.comuna
                return (
                  <li key={visit.id}>
                    <label className="flex cursor-pointer items-start gap-3 px-4 py-4 border-l-4 border-transparent transition-colors hover:bg-slate-50 has-[:checked]:border-teal-500 has-[:checked]:bg-teal-50 sm:px-6">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-5 w-5 shrink-0 scroll-mt-32 accent-teal-700"
                        checked={selected.has(key)}
                        onChange={() => toggleVisit(key)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="break-words font-medium text-slate-950">{visit.nombre ?? 'Por identificar'}</span>
                          {!visit.notificacionId && (
                            <span className="text-xs text-slate-600">Sin notificación</span>
                          )}
                        </span>
                        <span className="mt-1 flex items-start gap-1.5 text-sm text-slate-600">
                          <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                          <span className="min-w-0 break-words">{visit.direccion ?? 'Sin dirección registrada'} · {visit.comuna?.nombre ?? 'Sin comuna registrada'}</span>
                        </span>
                        {needsReview && (
                          <span className="mt-2 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-950">
                            Revisar dirección
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </section>
      {stage !== 'initial' && <AddressReview active={stage === 'review'} selected={selectedVisits} planningContext={planningContext} onBack={() => {
        setStage('selection')
        requestAnimationFrame(() => document.getElementById('review-visits')?.focus())
      }} />}
    </>
  )
}
