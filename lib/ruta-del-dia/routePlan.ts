import { z } from 'zod'
import { fieldProgressSchema } from './fieldRoute'
import type { NavigationTarget } from './addresses'

export const MAX_ROUTE_STOPS = 25

const id = z.string().trim().min(1).max(700)
const address = z.string().trim().min(3).max(350)
const label = z.string().trim().min(1).max(350)
const coordinates = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).strict()
const placePoint = z.object({ placeId: z.string().trim().min(1).max(255) }).strict()
const pinPoint = z.object({ coordinates }).strict()
const point = z.union([placePoint, pinPoint])

const start = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['office', 'manual']), address }),
  z.object({ kind: z.literal('location'), coordinates }),
])
const finish = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('start') }),
  z.object({ kind: z.literal('manual'), address }),
  z.object({ kind: z.literal('stop'), stopId: id }),
])
const mode = z.enum(['fixed', 'farthest'])
const routeSettings = { mode, start, finish }
const target = z.discriminatedUnion('source', [
  z.object({ source: z.literal('google_maps'), kind: z.enum(['address', 'reference']), label, point: placePoint }),
  z.object({ source: z.literal('manual_pin'), kind: z.literal('reference'), label, point: pinPoint }),
])
const visitRef = z.object({ diligenciaId: id, candidateId: id })
const visit = visitRef.extend({
  rolId: id,
  rol: z.string(),
  name: z.string().nullable(),
  address: z.string().nullable(),
  comuna: z.string().nullable(),
  notificationId: id.nullable(),
  recipientId: id.nullable(),
})
const stop = z.object({ id, target })

export type RouteStart = z.infer<typeof start>
export type RouteFinish = z.infer<typeof finish>
export type RouteMode = z.infer<typeof mode>
export type RoutePoint = z.infer<typeof point>
export type DurableTarget = z.infer<typeof target>
export type VisitRef = z.infer<typeof visitRef>
export type RouteVisit = z.infer<typeof visit>
export type PlannedStop = z.infer<typeof stop> & { visits: RouteVisit[] }
export type RouteSettings = { mode: RouteMode; start: RouteStart; finish: RouteFinish }

function settingsProblem(input: RouteSettings & { stops: { id: string }[] }) {
  if (new Set(input.stops.map(item => item.id)).size !== input.stops.length) return 'Hay paradas duplicadas.'
  if (input.mode === 'farthest' && (input.start.kind !== 'office' || input.finish.kind !== 'start')) {
    return 'El modo de la parada más lejana requiere salir y volver a la oficina.'
  }
  const finish = input.finish
  if (finish.kind === 'stop' && !input.stops.some(item => item.id === finish.stopId)) return 'La parada de llegada ya no está en la ruta.'
  return null
}

export const optimizeRouteSchema = z.object({
  ...routeSettings,
  stops: z.array(z.object({ id, point })).min(1).max(MAX_ROUTE_STOPS),
}).superRefine((input, ctx) => {
  const error = settingsProblem(input)
  if (error) ctx.addIssue({ code: 'custom', message: error })
})

export type OptimizeRouteInput = z.infer<typeof optimizeRouteSchema>
export type DriveEstimate = { distanceMeters: number; durationSeconds: number }
export type OptimizationResult =
  | { status: 'ready'; stopIds: string[]; estimate: DriveEstimate; firstLeg?: DriveEstimate; mapUrl?: string | null }
  | { status: 'unreachable'; stopIds: string[] }
  | { status: 'unavailable' | 'route_not_found' }

const persistedSettings = { ...routeSettings, firstStopId: id.nullable() }

export const storedRouteSchema = z.object({
  ...persistedSettings,
  stops: z.array(stop.extend({ visits: z.array(visit).min(1) })).min(1).max(MAX_ROUTE_STOPS),
  pending: z.array(visit),
  field: fieldProgressSchema.optional(),
})

export type RoutePlan = z.infer<typeof storedRouteSchema>
export type SavedRoute = { date: string; revision: number; plan: RoutePlan }

export const saveRouteSchema = z.object({
  ...persistedSettings,
  date: z.iso.date(),
  expectedRevision: z.number().int().min(1).max(2147483646).nullable(),
  stops: z.array(stop.extend({ visits: z.array(visitRef).min(1).max(250) })).min(1).max(MAX_ROUTE_STOPS),
  pending: z.array(visitRef).max(250),
}).superRefine((input, ctx) => {
  const error = settingsProblem(input)
  if (error) ctx.addIssue({ code: 'custom', message: error })
  if (input.mode === 'farthest' && input.stops[0]?.id !== input.firstStopId) {
    ctx.addIssue({ code: 'custom', message: 'Calcula primero qué parada queda más lejos de la oficina.' })
  }
  if (input.mode === 'fixed' && input.firstStopId !== null) {
    ctx.addIssue({ code: 'custom', message: 'La primera parada solo se fija en el modo de la parada más lejana.' })
  }
  if (input.finish.kind === 'stop' && input.stops.at(-1)?.id !== input.finish.stopId) {
    ctx.addIssue({ code: 'custom', message: 'La parada de llegada debe quedar al final de la ruta.' })
  }
  const visits = [...input.stops.flatMap(item => item.visits), ...input.pending]
  if (new Set(visits.map(visitKey)).size !== visits.length) ctx.addIssue({ code: 'custom', message: 'Cada visita debe aparecer una sola vez.' })
  if (new Set(input.stops.map(item => routePointKey(item.target.point))).size !== input.stops.length) {
    ctx.addIssue({ code: 'custom', message: 'Agrupa las visitas que comparten destino en una parada.' })
  }
})

export type SaveRouteInput = z.infer<typeof saveRouteSchema>

export function durableTarget(input: NavigationTarget): DurableTarget | null {
  if (input.source === 'google_maps' && input.point.placeId && input.lookupLabel) {
    return {
      source: 'google_maps', kind: input.kind, label: input.lookupLabel,
      point: { placeId: input.point.placeId },
    }
  }
  if (input.source === 'manual_pin' && input.kind === 'reference' && input.point.coordinates) {
    return { source: 'manual_pin', kind: input.kind, label: input.label, point: { coordinates: input.point.coordinates } }
  }
  return null
}

export function visitKey(visit: VisitRef) {
  return JSON.stringify([visit.diligenciaId, visit.candidateId])
}

export function routePointKey(point: RoutePoint) {
  return 'placeId' in point
    ? 'place:' + point.placeId
    : 'pin:' + point.coordinates.latitude + ',' + point.coordinates.longitude
}

export function applyStopOrder<T extends { id: string }>(stops: T[], ids: string[]): T[] | null {
  if (ids.length !== stops.length || new Set(ids).size !== stops.length) return null
  const byId = new Map(stops.map(stop => [stop.id, stop]))
  const ordered = ids.map(id => byId.get(id))
  return ordered.every((item): item is T => !!item) ? ordered : null
}

export function enforceFixedStops<T extends { id: string }>(stops: T[], firstId: string | null, finish: RouteFinish) {
  const lastId = finish.kind === 'stop' ? finish.stopId : null
  const first = stops.find(stop => stop.id === firstId)
  const last = stops.find(stop => stop.id === lastId)
  return [ ...(first ? [first] : []), ...stops.filter(stop => stop !== first && stop !== last), ...(last && last !== first ? [last] : []) ]
}
