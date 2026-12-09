import { z } from 'zod'
import { liveSnapshot, type RetiroLiveSnapshot } from './retiro-operation'
import { receptorNonce, receptorProof } from './receptor-proof'

export const retiroDispatchClaims = z.strictObject({
  id: z.uuid(), context: z.uuid(), digest: receptorNonce, proofDigest: receptorNonce,
  expiresAt: z.number().int().positive(),
})
export const retiroDispatchTicket = z.strictObject({
  claims: retiroDispatchClaims, signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
})
export const retiroBrowserRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('retirarStart'), id: z.uuid(), snapshot: liveSnapshot }),
  z.strictObject({ action: z.literal('retirarProof'), id: z.uuid(), context: z.uuid(),
    phase: z.enum(['prepare', 'claim']), nonce: receptorNonce }),
  z.strictObject({ action: z.literal('retirarAssist'), ticket: retiroDispatchTicket }),
])
export const retiroBrowserProof = receptorProof
export const retiroBrowserStep = z.enum([
  'verify-ticket', 'verify-pair', 'reopen-case', 'check-assignments', 'open-editor', 'select-action', 'save-action',
  'open-confirmation', 'check-confirmation', 'manual-confirmation', 'desktop-confirmation', 'read-success',
])
export const retiroBrowserResult = z.discriminatedUnion('outcome', [
  z.strictObject({ outcome: z.literal('acknowledged'), pendingVerified: z.boolean().optional() }),
  z.strictObject({ outcome: z.literal('uncertain'), failedStep: retiroBrowserStep.optional() }),
])
export type RetiroDispatchClaims = z.infer<typeof retiroDispatchClaims>
export type RetiroDispatchTicket = z.infer<typeof retiroDispatchTicket>

export const liveDigestMessage = (snapshot: RetiroLiveSnapshot, displayDigest: string) =>
  JSON.stringify([snapshot.corteId, snapshot.tribunalId, displayDigest])
export function retiroDisplayMessage(snapshot: RetiroLiveSnapshot) {
  const { corteId: _corte, tribunalId: _tribunal, assignments, ...target } = liveSnapshot.parse(snapshot)
  return JSON.stringify({ target, assignments })
}
export const dispatchMessage = (claims: RetiroDispatchClaims) =>
  JSON.stringify(['ojv-retirar-dispatch-v1', claims.id, claims.context, claims.digest, claims.proofDigest, claims.expiresAt])

export async function sha256Text(message: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(message)))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function browserRetiroDigest(snapshot: RetiroLiveSnapshot) {
  const parsed = liveSnapshot.parse(snapshot)
  return sha256Text(liveDigestMessage(parsed, await sha256Text(retiroDisplayMessage(parsed))))
}

export async function verifyDispatchTicket(ticket: RetiroDispatchTicket, publicKey: string, now = Date.now()) {
  if (ticket.claims.expiresAt <= now) return false
  try {
    const decode = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), ch => ch.charCodeAt(0))
    const key = await crypto.subtle.importKey('spki', decode(publicKey), 'Ed25519', false, ['verify'])
    return await crypto.subtle.verify('Ed25519', key, decode(ticket.signature), new TextEncoder().encode(dispatchMessage(ticket.claims)))
  } catch { return false }
}
