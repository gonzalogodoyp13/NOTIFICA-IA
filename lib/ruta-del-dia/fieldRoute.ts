import type { DurableTarget, RouteVisit } from './routePlan'
import { z } from 'zod'

export const fieldProgressSchema = z.object({
  skippedStops: z.array(z.string()),
  visits: z.record(z.string(), z.object({ notificationId: z.string(), recorded: z.boolean().optional() })),
})

export type FieldProgress = z.infer<typeof fieldProgressSchema>
export type FieldVisitState = 'pending' | 'started' | 'recorded' | 'unavailable'
export type FieldVisit = RouteVisit & {
  state: FieldVisitState
  executionSaved: boolean
  hasEstampo: boolean
  negativeSearch: boolean
  issue?: string
  workflowHref?: string
  caseHref?: string
  canStart: boolean
  canRecord: boolean
}

export type FieldStop = {
  id: string
  target: DurableTarget
  visits: FieldVisit[]
  skipped: boolean
}

export type FieldRoute = {
  date: string
  revision: number
  stops: FieldStop[]
  pending: FieldVisit[]
}

const identifier = z.string().min(1).max(700)
const actionContext = { date: z.iso.date(), revision: z.number().int().min(1) }
export const fieldActionSchema = z.discriminatedUnion('action', [
  z.object({ ...actionContext, action: z.enum(['skip', 'resume']), stopId: identifier }),
  z.object({
    ...actionContext,
    action: z.enum(['start', 'record']),
    diligenciaId: identifier,
    candidateId: identifier,
  }),
])

export type FieldAction = z.infer<typeof fieldActionSchema>

export function hasFieldWork(stop: FieldStop) {
  return stop.visits.some(visit => visit.state === 'pending' || visit.state === 'started')
}

export function nextFieldStop(stops: FieldStop[]) {
  return stops.find(stop => !stop.skipped && hasFieldWork(stop))
}

export function fieldCaseHref(rolId: string, target?: { diligenciaId: string; notificationId: string; step: 1 | 2 | 3 }) {
  const params = new URLSearchParams({ tab: 'diligencias', fromRuta: '1' })
  if (target) {
    params.set('diligenciaId', target.diligenciaId)
    params.set('notificacionId', target.notificationId)
    params.set('step', String(target.step))
  }
  return '/roles/' + encodeURIComponent(rolId) + '?' + params.toString()
}

export function fieldDirectionsUrl(target: DurableTarget) {
  const point = target.point
  const params = new URLSearchParams({ api: '1', travelmode: 'driving', dir_action: 'navigate' })
  if ('placeId' in point) {
    params.set('destination', target.label)
    params.set('destination_place_id', point.placeId)
  } else {
    params.set('destination', point.coordinates.latitude + ',' + point.coordinates.longitude)
  }
  return 'https://www.google.com/maps/dir/?' + params.toString()
}
