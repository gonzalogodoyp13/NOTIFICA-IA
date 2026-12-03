import { asJsonObject, getString } from '@/lib/utils/json'
import { hasNotificationExecutionDate } from '@/lib/workflow/notificationExecution'
import { deriveNotificationWorkflowState } from '@/lib/workflow/notificationStatus'

type Comuna = { id: number; nombre: string }

type Recipient = {
  id: string
  nombre: string
  direccion: string | null
  comuna: Comuna | null
}

export type VisitCandidate = {
  id: string
  notificacionId: string | null
  ejecutadoId: string | null
  nombre: string | null
  direccion: string | null
  comuna: Comuna | null
}

export type VisitGroup = {
  diligenciaId: string
  rolId: string
  rol: string
  tipo: string
  fecha: string
  visits: VisitCandidate[]
}

type ActiveNotification = {
  id: string
  ejecutadoId: string | null
  meta: unknown
  documentos: Parameters<typeof deriveNotificationWorkflowState>[0]
}

export function buildVisitCandidates(
  diligenciaMeta: unknown,
  recipients: Recipient[],
  activeNotifications: ActiveNotification[]
): VisitCandidate[] {
  const byId = new Map(recipients.map(recipient => [recipient.id, recipient]))
  const meta = asJsonObject(diligenciaMeta)
  const targetId = getString(meta?.ejecutadoId)
  const addressId = getString(meta?.direccionId)
  const addressRecord = addressId ? byId.get(addressId) : undefined
  const covered = new Set<string>()
  let hasUnassignedNotification = false
  const visits: VisitCandidate[] = []

  function candidate(recipient: Recipient | undefined, notificacionId: string | null): VisitCandidate {
    const address = recipient && (recipient.id === targetId || (!targetId && recipients.length === 1))
      ? addressRecord ?? recipient
      : recipient

    return {
      id: notificacionId ? `notification:${notificacionId}` : `recipient:${recipient?.id ?? 'unknown'}`,
      notificacionId,
      ejecutadoId: recipient?.id ?? null,
      nombre: recipient?.nombre.trim() || null,
      direccion: address?.direccion?.trim() || null,
      comuna: address?.comuna ?? null,
    }
  }

  for (const notification of activeNotifications) {
    const recipient = notification.ejecutadoId
      ? byId.get(notification.ejecutadoId)
      : recipients.length === 1 ? recipients[0] : undefined

    if (recipient) covered.add(recipient.id)
    else hasUnassignedNotification = true

    if (hasNotificationExecutionDate(notification.meta) ||
      deriveNotificationWorkflowState(notification.documentos).hasEstampoPdf) continue

    visits.push(candidate(recipient, notification.id))
  }

  // A legacy notification without a recipient can already represent one of these people.
  if (!hasUnassignedNotification) {
    for (const recipient of recipients) {
      if (!covered.has(recipient.id)) visits.push(candidate(recipient, null))
    }
  }

  if (recipients.length === 0 && activeNotifications.length === 0) visits.push(candidate(undefined, null))
  return visits
}
