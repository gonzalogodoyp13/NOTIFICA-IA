import 'server-only'

import { randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { recordCriticalEvent } from '@/lib/audit/activityEvent'
import { syncDiligenceWorkflowState } from '@/lib/roles/workflowState'

type Actor = Parameters<typeof recordCriticalEvent>[1] & { id: string }

export async function createWorkflowNotification(tx: Prisma.TransactionClient, actor: Actor, input: {
  diligenciaId: string
  rolId: string
  recipientId: string
  bankId: number | null
}) {
  const created = await tx.notificacion.create({
    data: {
      id: randomUUID(),
      diligenciaId: input.diligenciaId,
      ejecutadoId: input.recipientId,
      bancoId: input.bankId,
      meta: {},
      updatedAt: new Date(),
    },
    select: {
      id: true,
      diligenciaId: true,
      ejecutadoId: true,
      meta: true,
      createdAt: true,
      updatedAt: true,
    },
  })
  await syncDiligenceWorkflowState(input.diligenciaId, tx, { officeId: actor.officeId, userId: actor.id })
  await recordCriticalEvent(tx, actor, {
    eventType: 'notification.created',
    module: 'notificaciones',
    result: 'success',
    recordType: 'Notificacion',
    recordId: created.id,
    rolId: input.rolId,
    description: 'Notificacion creada.',
    metadata: { notificationId: created.id, diligenceId: created.diligenciaId, executedPartyId: created.ejecutadoId },
  })
  return created
}
