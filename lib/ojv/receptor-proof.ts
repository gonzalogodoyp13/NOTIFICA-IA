import { z } from 'zod'

export const receptorNonce = z.string().regex(/^[a-f0-9]{64}$/)
const proofDigest = z.string().regex(/^[a-f0-9]{64}$/)
export const receptorChallenge = z.strictObject({
  nonce: receptorNonce,
  expiresAt: z.number().int().positive(),
  signature: proofDigest,
})
export const receptorProof = z.strictObject({ proof: z.string().min(344).max(1024).regex(/^[A-Za-z0-9+/]+={0,2}$/) })
export const receptorCheckRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('challenge') }),
  z.strictObject({ action: z.literal('check'), challenge: receptorChallenge, ...receptorProof.shape }),
])

export function canonicalReceptorRut(input: string) {
  const text = input.trim()
  if (!/^(?:\d{6,8}|\d{3}\.\d{3}|\d{1,2}\.\d{3}\.\d{3})-[\dkK]$/.test(text)) return null
  const [digits, check] = text.replaceAll('.', '').toUpperCase().split('-')
  if (digits.startsWith('0')) return null
  let sum = 0
  for (let index = digits.length - 1; index >= 0; index--) {
    sum += Number(digits[index]) * (2 + (digits.length - 1 - index) % 6)
  }
  const expected = '0123456789K'[(11 - sum % 11) % 11]
  return check === expected ? `${digits}-${check}` : null
}

export const receptorProofMessage = (nonce: string, rut: string) => `ojv-receptor-profile-v1:${nonce}:${rut}`

export async function browserReceptorProof(rut: string, nonce: string, publicKey: string) {
  const bytes = Uint8Array.from(atob(publicKey), char => char.charCodeAt(0))
  const key = await crypto.subtle.importKey('spki', bytes, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'])
  const encrypted = await crypto.subtle.encrypt('RSA-OAEP', key, new TextEncoder().encode(receptorProofMessage(nonce, rut)))
  return { proof: btoa(String.fromCharCode(...new Uint8Array(encrypted))) }
}
