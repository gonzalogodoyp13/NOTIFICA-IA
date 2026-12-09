import { z } from 'zod'
import { receptorChallenge, receptorProof } from './receptor-proof'

const id = z.uuid()
const label = z.string().trim().min(1).max(512)
const assignment = z.strictObject({ row: id, party: label, action: label })

export const retiroSnapshot = z.strictObject({
  matter: z.literal('Civil'),
  rit: z.string().regex(/^[A-Z]-\d{1,10}-\d{4}(?:-[A-Z])?$/),
  court: label,
  book: label,
  portalDate: label,
  assignments: z.array(assignment).min(1).max(30)
    .refine(rows => new Set(rows.map(row => row.row)).size === rows.length),
})

const attempt = { id, context: id }
const claim = { ...attempt, authorization: z.string().max(4096), snapshot: retiroSnapshot }
export const retiroSimulationRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('prepare'), ...attempt, snapshot: retiroSnapshot }),
  z.strictObject({ action: z.literal('claim'), ...claim }),
  z.strictObject({ action: z.literal('cancel'), id }),
  z.strictObject({ action: z.literal('observe'), ...attempt,
    result: z.enum(['acknowledged', 'rejected', 'uncertain', 'lost-success']) }),
  z.strictObject({ action: z.literal('reconcile'), id }),
])

export type RetiroSnapshot = z.infer<typeof retiroSnapshot>
export type RetiroSimulationRequest = z.infer<typeof retiroSimulationRequest>

const courtCode = z.string().regex(/^[1-9]\d{0,9}$/)
export const liveSnapshot = retiroSnapshot.extend({ corteId: courtCode, tribunalId: courtCode })
const liveAttempt = { ...attempt, snapshot: liveSnapshot }
const profileEvidence = { challenge: receptorChallenge, ...receptorProof.shape }
const liveGrant = z.string().regex(/^[a-f0-9]{64}$/)
export const retiroLiveAuthorizationRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('challenge'), phase: z.enum(['prepare', 'claim']), ...liveAttempt }),
  z.strictObject({ action: z.literal('prepare'), ...liveAttempt, ...profileEvidence }),
  z.strictObject({ action: z.literal('claim'), ...liveAttempt, ...profileEvidence,
    authorization: liveGrant }),
  z.strictObject({ action: z.literal('observe'), ...liveAttempt, authorization: liveGrant,
    outcome: z.enum(['acknowledged', 'uncertain']) }),
])
export type RetiroLiveSnapshot = z.infer<typeof liveSnapshot>
export type RetiroLiveAuthorizationRequest = z.infer<typeof retiroLiveAuthorizationRequest>

const parties = new Set(['DTE. Ejemplo', 'DDO. Prueba', 'AB.DTE. Ejemplo'])
const actions = new Set(['Notificación de demanda', 'Embargo', 'Certificación'])
export function isSyntheticRetiro(snapshot: RetiroSnapshot) {
  return snapshot.rit === 'C-77-2099-D' && snapshot.court === 'Tribunal de ejemplo' &&
    snapshot.portalDate === '19-11-2099' &&
    ['1 Principal', '2 Apremio'].includes(snapshot.book) &&
    snapshot.assignments.every(row => parties.has(row.party) && actions.has(row.action) &&
      (snapshot.book !== '2 Apremio' || row.party === 'DDO. Prueba'))
}

export function estimatedRetiroDate(portalDate: string) {
  const value = portalDate.trim()
  const yearFirst = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(value)
  const dayFirst = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(value)
  const iso = yearFirst ? yearFirst.slice(1).join('-')
    : dayFirst ? [dayFirst[3], dayFirst[2], dayFirst[1]].join('-') : ''
  if (!z.iso.date().safeParse(iso).success) return null
  const date = new Date(iso)
  date.setUTCDate(date.getUTCDate() + 14)
  return new Intl.DateTimeFormat('es-CL', { dateStyle: 'short', timeZone: 'UTC' }).format(date)
}
