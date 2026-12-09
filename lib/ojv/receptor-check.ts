import { constants, createHmac, createPrivateKey, privateDecrypt, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { canonicalReceptorRut, receptorChallenge, receptorProofMessage } from './receptor-proof'

type Actor = { authUserId: string; officeId: number }
type Challenge = z.infer<typeof receptorChallenge>
const bindings = z.array(z.strictObject({ authUserId: z.uuid(), officeId: z.number().int().positive(), rut: z.string() }))
  .min(1).max(100)
const lifetime = 45_000

export function configuredReceptorFor(config: string | undefined, actor: Actor) {
  if (!config) return null
  let input: unknown
  try { input = JSON.parse(config) } catch { return null }
  const parsed = bindings.safeParse(input)
  if (!parsed.success) return null
  const entries = parsed.data.map(entry => ({ ...entry, rut: canonicalReceptorRut(entry.rut) }))
  const users = new Set(entries.map(entry => entry.authUserId))
  const receptors = new Set(entries.map(entry => entry.rut))
  if (users.size !== entries.length || receptors.size !== entries.length || receptors.has(null)) return null
  return entries.find(entry => entry.authUserId === actor.authUserId && entry.officeId === actor.officeId)?.rut ?? null
}

function signChallenge(secret: string, actor: Actor, rut: string, challenge: Omit<Challenge, 'signature'>, purpose: string) {
  const claims = JSON.stringify(['ojv-profile-check-v1', purpose, actor.authUserId, actor.officeId, rut, challenge.nonce, challenge.expiresAt])
  return createHmac('sha256', secret).update(claims).digest('hex')
}

export function issueReceptorChallenge(secret: string, actor: Actor, rut: string, now = Date.now(), purpose = 'profile'): Challenge {
  const challenge = { nonce: randomBytes(32).toString('hex'), expiresAt: now + lifetime }
  return { ...challenge, signature: signChallenge(secret, actor, rut, challenge, purpose) }
}

function equalDigest(first: string, second: string) {
  return /^[a-f0-9]{64}$/.test(first) && timingSafeEqual(Buffer.from(first, 'hex'), Buffer.from(second, 'hex'))
}

export function verifyReceptorProof(
  secret: string, privateKey: string, actor: Actor, rut: string, challenge: Challenge, proof: string,
  now = Date.now(), purpose = 'profile',
) {
  if (challenge.expiresAt <= now ||
    !equalDigest(challenge.signature, signChallenge(secret, actor, rut, challenge, purpose))) return false
  try {
    const key = createPrivateKey({ key: Buffer.from(privateKey, 'base64'), format: 'der', type: 'pkcs8' })
    const observed = privateDecrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(proof, 'base64'))
    const expected = Buffer.from(receptorProofMessage(challenge.nonce, rut))
    return observed.length === expected.length && timingSafeEqual(observed, expected)
  } catch {
    return false
  }
}
