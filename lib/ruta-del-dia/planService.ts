import 'server-only'

import { Prisma } from '@prisma/client'
import { ApiError } from '@/lib/api/server'
import { santiagoDateKey } from '@/lib/dashboard/time'
import { prisma } from '@/lib/prisma'
import { loadVisitGroups } from './service'
import { storedRouteSchema, visitKey, type RoutePlan, type RouteVisit, type SavedRoute, type SaveRouteInput, type VisitRef } from './routePlan'

type RouteOwner = { id: string; officeId: number }

function routeOwner(user: RouteOwner) {
  return { officeId: user.officeId, userId: user.id }
}

export function dailyRouteWhere(user: RouteOwner, date: string) {
  return { ...routeOwner(user), fecha: new Date(date + 'T00:00:00.000Z') }
}

export async function hasDailyRoute(user: RouteOwner) {
  return Boolean(await prisma.rutaDiaria.findUnique({
    where: { officeId_userId_fecha: dailyRouteWhere(user, santiagoDateKey()) },
    select: { revision: true },
  }))
}

export async function getDailyRoute(user: RouteOwner, date: string): Promise<SavedRoute | null> {
  const row = await prisma.rutaDiaria.findUnique({
    where: { officeId_userId_fecha: dailyRouteWhere(user, date) },
    select: { revision: true, plan: true },
  })
  return row ? { date, revision: row.revision, plan: storedRouteSchema.parse(row.plan) } : null
}

export async function getRouteOffice(user: RouteOwner) {
  const office = await prisma.office.findUnique({ where: { id: user.officeId }, select: { pdfReceptorDireccionLinea: true } })
  const value = office?.pdfReceptorDireccionLinea?.trim()
  const address = value && value.length >= 3 && value.length <= 350 ? value : null
  const confirmed = address ? Boolean(await prisma.rutaDiaria.findFirst({
    where: { ...routeOwner(user), direccionOficina: address },
    select: { revision: true },
  })) : false
  return { address, confirmed }
}

function routeConflict() {
  return new ApiError('CONFLICT', 'La ruta guardada cambió en otro dispositivo. Abre la versión guardada para ver los cambios.', 409)
}

export async function saveDailyRoute(user: RouteOwner, input: SaveRouteInput): Promise<SavedRoute> {
  const today = santiagoDateKey()
  if (input.date !== today) throw new ApiError('CONFLICT', 'Cambió el día en la oficina. Vuelve a abrir Ruta del día.', 409)

  const refs = [...input.stops.flatMap(stop => stop.visits), ...input.pending]
  const diligenceIds = [...new Set(refs.map(visit => visit.diligenciaId))]
  const [groups, previous] = await Promise.all([
    loadVisitGroups(user.officeId, diligenceIds),
    input.expectedRevision === null ? Promise.resolve(null) : getDailyRoute(user, today),
  ])
  if (input.expectedRevision !== (previous?.revision ?? null)) throw routeConflict()

  const available = new Map<string, RouteVisit>()
  if (previous) {
    // A visit can be executed elsewhere after planning. Keep existing snapshots
    // only while their underlying diligencia still belongs to this office.
    const currentDiligencias = await prisma.diligencia.findMany({
      where: { id: { in: diligenceIds }, rol: { officeId: user.officeId } },
      select: { id: true },
    })
    const inOffice = new Set(currentDiligencias.map(item => item.id))
    for (const visit of [...previous.plan.stops.flatMap(stop => stop.visits), ...previous.plan.pending]) {
      if (inOffice.has(visit.diligenciaId)) available.set(visitKey(visit), visit)
    }
  }

  for (const group of groups) {
    for (const visit of group.visits) {
      const item = {
        diligenciaId: group.diligenciaId,
        candidateId: visit.id,
        rolId: group.rolId,
        rol: group.rol,
        name: visit.nombre,
        address: visit.direccion,
        comuna: visit.comuna?.nombre ?? null,
        notificationId: visit.notificacionId,
        recipientId: visit.ejecutadoId,
      }
      available.set(visitKey(item), item)
    }
  }

  function getVisit(ref: VisitRef): RouteVisit {
    const item = available.get(visitKey(ref))
    if (!item) throw new ApiError('CONFLICT', 'Una de las visitas ya no está disponible. Revisa la selección antes de guardar.', 409)
    return item
  }

  const plan: RoutePlan = {
    start: input.start,
    finish: input.finish,
    mode: input.mode,
    firstStopId: input.firstStopId,
    stops: input.stops.map(stop => ({ ...stop, visits: stop.visits.map(getVisit) })),
    pending: input.pending.map(getVisit),
  }
  if (previous?.plan.field) {
    const keys = new Set(refs.map(visitKey))
    const stopIds = new Set(plan.stops.map(stop => stop.id))
    plan.field = {
      skippedStops: previous.plan.field.skippedStops.filter(stopId => stopIds.has(stopId)),
      visits: Object.fromEntries(Object.entries(previous.plan.field.visits).filter(([key]) => keys.has(key))),
    }
  }
  const where = dailyRouteWhere(user, today)
  const direccionOficina = input.start.kind === 'office' ? input.start.address : undefined
  if (input.expectedRevision === null) {
    try {
      await prisma.rutaDiaria.create({ data: { ...where, direccionOficina, plan }, select: { revision: true } })
      return { date: today, revision: 1, plan }
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw routeConflict()
      throw error
    }
  }
  const update = await prisma.rutaDiaria.updateMany({
    where: { ...where, revision: input.expectedRevision },
    data: { plan, direccionOficina, revision: { increment: 1 } },
  })
  if (update.count !== 1) throw routeConflict()
  return { date: today, revision: input.expectedRevision + 1, plan }
}
