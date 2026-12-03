import 'server-only'

import type { Prisma } from '@prisma/client'
import type { ActivityContext } from '@/lib/audit/activityEvent'
import { ApiError } from '@/lib/api/server'
import { santiagoDateKey } from '@/lib/dashboard/time'
import { prisma } from '@/lib/prisma'
import { isRoleWorkflowReadOnly } from '@/lib/roles/workflowState'
import { workflowTransaction } from '@/lib/signing/transaction'
import { createWorkflowNotification } from '@/lib/workflow/createNotification'
import { hasNotificationExecutionDate } from '@/lib/workflow/notificationExecution'
import { deriveNotificationWorkflowState } from '@/lib/workflow/notificationStatus'
import { fieldCaseHref, type FieldAction, type FieldProgress, type FieldRoute, type FieldVisit } from './fieldRoute'
import { dailyRouteWhere } from './planService'
import { storedRouteSchema, visitKey, type RoutePlan, type RouteVisit, type SavedRoute } from './routePlan'

type Owner = { id: string; officeId: number }
type FieldActor = Owner & ActivityContext

function loadDiligences(db: Pick<Prisma.TransactionClient, 'diligencia'>, officeId: number, ids: string[]) {
  return db.diligencia.findMany({
    where: { id: { in: ids }, rol: { officeId } },
    select: {
      id: true,
      rolId: true,
      estado: true,
      rol: {
        select: {
          estado: true,
          demanda: { select: { officeId: true, bancoId: true, ejecutados: { select: { id: true } } } },
        },
      },
      notificaciones: {
        where: { voidedAt: null },
        select: {
          id: true,
          ejecutadoId: true,
          meta: true,
          documentos: {
            where: { officeId, voidedAt: null, tipo: { in: ['Recibo', 'Estampo'] } },
            select: {
              id: true, tipo: true, pdfId: true, currentVersionId: true, createdAt: true,
              currentVersion: { select: { deletedAt: true } },
              estampoBase: { select: { categoria: true } },
            },
          },
        },
      },
    },
  })
}

type Diligence = Awaited<ReturnType<typeof loadDiligences>>[number]
type Notification = Diligence['notificaciones'][number]

function planVisits(plan: RoutePlan) {
  return [...plan.stops.flatMap(stop => stop.visits), ...plan.pending]
}

function getNotificationId(visit: RouteVisit, progress: FieldProgress) {
  return progress.visits[visitKey(visit)]?.notificationId ?? visit.notificationId
}

function reservedNotifications(plan: RoutePlan, progress: FieldProgress) {
  return new Set(planVisits(plan).map(visit => getNotificationId(visit, progress)).filter((id): id is string => id !== null))
}

function resolveVisit(
  visit: RouteVisit,
  diligence: Diligence | undefined,
  progress: FieldProgress,
  reserved: Set<string>,
  officeId: number
): { notification?: Notification; issue?: string } {
  if (!diligence || diligence.rolId !== visit.rolId) return { issue: 'La diligencia ya no está disponible en tu oficina.' }

  const linkedId = getNotificationId(visit, progress)
  const candidates = diligence.notificaciones
  if (linkedId) {
    const notification = candidates.find(candidate => candidate.id === linkedId)
    if (!notification) return { issue: 'La notificación vinculada ya no está vigente. Revisa la diligencia.' }
    if (visit.recipientId && notification.ejecutadoId && notification.ejecutadoId !== visit.recipientId) {
      return { issue: 'La persona de la notificación cambió. Revisa la diligencia.' }
    }
    return { notification }
  }

  const demand = diligence.rol.demanda
  if (!visit.recipientId || demand?.officeId !== officeId || !demand.ejecutados.some(item => item.id === visit.recipientId)) {
    return { issue: 'Revisa el destinatario en la diligencia antes de iniciar la visita.' }
  }

  const matches = candidates.filter(candidate => candidate.ejecutadoId === visit.recipientId)
  const [notification] = matches
  if (matches.length > 1 || (notification && reserved.has(notification.id)) ||
    (!notification && candidates.some(candidate => !candidate.ejecutadoId))) {
    return { issue: 'Hay otras notificaciones vigentes para esta persona. Identifica la visita en la diligencia.' }
  }
  return { notification }
}

function visitDetails(
  visit: RouteVisit, diligence: Diligence | undefined, progress: FieldProgress,
  reserved: Set<string>, officeId: number
) {
  const { notification, issue } = resolveVisit(visit, diligence, progress, reserved, officeId)
  const workflow = deriveNotificationWorkflowState(notification?.documentos)
  const executionSaved = hasNotificationExecutionDate(notification?.meta)
  const entry = progress.visits[visitKey(visit)]
  const started = !!notification && entry?.notificationId === notification.id
  const recorded = workflow.hasEstampoPdf || (started && entry.recorded === true && executionSaved)
  const caseHref = diligence && diligence.rolId === visit.rolId ? fieldCaseHref(diligence.rolId) : undefined
  const blockReason = issue ?? (
    diligence && (isRoleWorkflowReadOnly(diligence.rol.estado) || diligence.estado === 'fallida')
      ? 'La diligencia ya no admite cambios.'
      : notification && !notification.ejecutadoId
        ? 'La notificación requiere un destinatario. Revisa la diligencia.'
        : undefined
  )
  const step = notification && !blockReason && workflow.workflowStatus !== 'ejecutada'
    ? workflow.hasEstampoPdf ? 2
      : executionSaved && workflow.hasReciboPdf ? 3
      : executionSaved ? 2 : 1
    : null
  const workflowHref = step && notification && diligence
    ? fieldCaseHref(diligence.rolId, { diligenciaId: diligence.id, notificationId: notification.id, step })
    : undefined

  const detail: FieldVisit = {
    ...visit,
    state: recorded ? 'recorded' : blockReason ? 'unavailable' : started ? 'started' : 'pending',
    executionSaved,
    hasEstampo: workflow.hasEstampoPdf,
    negativeSearch: !!workflow.latestEstampo && notification?.documentos.some(
      doc => doc.id === workflow.latestEstampo?.id && doc.estampoBase?.categoria === 'BUSQUEDA_NEGATIVA'
    ) === true,
    issue: blockReason,
    workflowHref,
    caseHref,
    canStart: !blockReason && !recorded && !started,
    canRecord: !blockReason && !recorded && !!notification && executionSaved,
  }
  return { detail, notification }
}

function toFieldRoute(saved: SavedRoute, diligences: Diligence[], officeId: number): FieldRoute {
  const progress: FieldProgress = saved.plan.field ?? { skippedStops: [], visits: {} }
  const reserved = reservedNotifications(saved.plan, progress)
  const byId = new Map(diligences.map(diligence => [diligence.id, diligence]))
  const details = (visit: RouteVisit) => visitDetails(visit, byId.get(visit.diligenciaId), progress, reserved, officeId).detail

  return {
    date: saved.date,
    revision: saved.revision,
    stops: saved.plan.stops.map(stop => ({
      id: stop.id,
      target: stop.target,
      skipped: progress.skippedStops.includes(stop.id),
      visits: stop.visits.map(details),
    })),
    pending: saved.plan.pending.map(details),
  }
}

export async function getFieldRoute(user: Owner, saved: SavedRoute) {
  const ids = [...new Set(planVisits(saved.plan).map(visit => visit.diligenciaId))]
  return toFieldRoute(saved, await loadDiligences(prisma, user.officeId, ids), user.officeId)
}

export async function applyFieldAction(user: FieldActor, action: FieldAction): Promise<{ href?: string }> {
  if (action.date !== santiagoDateKey()) throw new ApiError('CONFLICT', 'Cambió el día en la oficina. Abre Ruta del día nuevamente.', 409)
  const where = dailyRouteWhere(user, action.date)
  const run = async (tx: Prisma.TransactionClient) => {
    const [row] = await tx.$queryRaw<{ revision: number; plan: Prisma.JsonValue }[]>`
      SELECT "revision", "plan" FROM public."rutas_diarias"
      WHERE "officeId" = ${where.officeId} AND "userId" = ${where.userId} AND "fecha" = ${action.date}::date
      FOR UPDATE
    `
    if (!row) throw new ApiError('NOT_FOUND', 'No hay una ruta guardada para hoy.', 404)
    if (row.revision !== action.revision) throw new ApiError('CONFLICT', 'La ruta cambió. Se actualizará para que puedas volver a intentar.', 409)

    const plan = storedRouteSchema.parse(row.plan)
    const progress: FieldProgress = plan.field ?? { skippedStops: [], visits: {} }
    const update = () => tx.rutaDiaria.update({
      where: { officeId_userId_fecha: where },
      data: { plan: { ...plan, field: progress }, revision: { increment: 1 } },
      select: { revision: true },
    })

    if ('stopId' in action) {
      if (!plan.stops.some(stop => stop.id === action.stopId)) throw new ApiError('NOT_FOUND', 'La parada ya no está en la ruta.', 404)
      const skipped = progress.skippedStops.includes(action.stopId)
      if (action.action === 'skip' && !skipped) {
        progress.skippedStops.push(action.stopId)
        await update()
      } else if (action.action === 'resume' && skipped) {
        progress.skippedStops = progress.skippedStops.filter(id => id !== action.stopId)
        await update()
      }
      return {}
    }

    const key = visitKey(action)
    const stop = plan.stops.find(item => item.visits.some(visit => visitKey(visit) === key))
    const visit = stop?.visits.find(item => visitKey(item) === key)
    if (!stop || !visit) throw new ApiError('NOT_FOUND', 'La visita no está en una parada de la ruta.', 404)
    if (progress.skippedStops.includes(stop.id)) throw new ApiError('CONFLICT', 'Reincorpora la parada antes de continuar la visita.', 409)

    const [diligence] = await loadDiligences(tx, user.officeId, [visit.diligenciaId])
    const reserved = reservedNotifications(plan, progress)
    const { detail, notification } = visitDetails(visit, diligence, progress, reserved, user.officeId)
    if (!diligence || detail.issue) throw new ApiError('CONFLICT', detail.issue ?? 'La visita no está disponible.', 409)

    if (action.action === 'record') {
      if (detail.state === 'recorded') return {}
      if (!notification || !detail.canRecord) throw new ApiError('CONFLICT', 'Guarda la fecha de ejecución en la notificación antes de confirmar la visita realizada.', 409)
      progress.visits[key] = { notificationId: notification.id, recorded: true }
      await update()
      return {}
    }

    if (notification) {
      if (detail.state !== 'recorded' && progress.visits[key]?.notificationId !== notification.id) {
        progress.visits[key] = { notificationId: notification.id }
        await update()
      }
      return { href: detail.workflowHref ?? detail.caseHref }
    }

    if (!visit.recipientId) throw new ApiError('CONFLICT', 'La visita requiere un destinatario.', 409)
    const created = await createWorkflowNotification(tx, user, {
      diligenciaId: diligence.id, rolId: diligence.rolId, recipientId: visit.recipientId,
      bankId: diligence.rol.demanda?.bancoId ?? null,
    })
    progress.visits[key] = { notificationId: created.id }
    await update()
    return { href: fieldCaseHref(diligence.rolId, { diligenciaId: diligence.id, notificationId: created.id, step: 1 }) }
  }

  // Take the existing office workflow lock before the plan row when an action can create a notification.
  return 'stopId' in action ? prisma.$transaction(run) : workflowTransaction(prisma, { officeId: user.officeId, userId: user.id }, run)
}
