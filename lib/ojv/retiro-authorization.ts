import { createHash, createHmac, sign, timingSafeEqual, type KeyObject } from 'node:crypto'
import { retiroSnapshot, type RetiroLiveSnapshot, type RetiroSnapshot } from './retiro-operation'
import { dispatchMessage, liveDigestMessage, retiroDisplayMessage, type RetiroDispatchClaims } from './retiro-dispatch'

export type RetiroAuthorization = {
  id: string
  officeId: number
  actorId: string
  receptor: string
  context: string
  digest: string
  expiresAt: number
}

export function retiroDigest(snapshot: RetiroSnapshot) {
  const { assignments, ...target } = retiroSnapshot.parse(snapshot)
  // The row IDs are local, opaque capabilities. Only the digest is persisted.
  return createHash('sha256').update(JSON.stringify({ target, assignments })).digest('hex')
}

function signRetiro(secret: string, binding: RetiroAuthorization, purpose: string) {
  const message = JSON.stringify([purpose, binding.id, binding.officeId, binding.actorId,
    binding.receptor, binding.context, binding.digest, binding.expiresAt])
  return createHmac('sha256', secret).update(message).digest('hex')
}

function verifyRetiro(secret: string, binding: RetiroAuthorization, signature: string, now: number, purpose: string) {
  if (binding.expiresAt <= now || !/^[a-f0-9]{64}$/.test(signature)) return false
  return timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(signRetiro(secret, binding, purpose), 'hex'))
}

export function signSimulatedRetiro(secret: string, binding: RetiroAuthorization) {
  return signRetiro(secret, binding, 'simulateRetiro')
}

export function verifySimulatedRetiro(secret: string, binding: RetiroAuthorization, signature: string, now: number) {
  return verifyRetiro(secret, binding, signature, now, 'simulateRetiro')
}

export function retiroLiveDigest(snapshot: RetiroLiveSnapshot) {
  const display = createHash('sha256').update(retiroDisplayMessage(snapshot)).digest('hex')
  return createHash('sha256').update(liveDigestMessage(snapshot, display)).digest('hex')
}

export function signDispatchTicket(claims: RetiroDispatchClaims, key: KeyObject) {
  return { claims, signature: sign(null, Buffer.from(dispatchMessage(claims)), key).toString('base64url') }
}

export function signLiveRetiro(secret: string, binding: RetiroAuthorization) {
  return signRetiro(secret, binding, 'authorizeLiveRetiro-v1')
}

export function verifyLiveRetiro(secret: string, binding: RetiroAuthorization, signature: string, now: number) {
  return verifyRetiro(secret, binding, signature, now, 'authorizeLiveRetiro-v1')
}
