import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { configuredReceptorFor, issueReceptorChallenge, verifyReceptorProof } from '@/lib/ojv/receptor-check'
import { browserReceptorProof, canonicalReceptorRut, receptorCheckRequest } from '@/lib/ojv/receptor-proof'

const actor = { authUserId: randomUUID(), officeId: 11 }
const rut = '12345678-5'
const secret = 'only-a-secret-for-the-receptor-test-fixture'
const keys = generateKeyPairSync('rsa', { modulusLength: 2048,
  publicKeyEncoding: { format: 'der', type: 'spki' },
  privateKeyEncoding: { format: 'der', type: 'pkcs8' },
})
const publicKey = keys.publicKey.toString('base64')
const privateKey = keys.privateKey.toString('base64')

afterEach(() => vi.unstubAllGlobals())

it('normalizes the portal RUT and rejects a malformed, invalid, duplicated or wrong-office mapping', () => {
  expect(canonicalReceptorRut(' 12.345.678-5 ')).toBe(rut)
  expect(canonicalReceptorRut('12.345.678-0')).toBeNull()
  expect(canonicalReceptorRut('12.345678-5')).toBeNull()
  expect(configuredReceptorFor(JSON.stringify([{ ...actor, rut }]), actor)).toBe(rut)
  expect(configuredReceptorFor(JSON.stringify([{ ...actor, rut }]), { ...actor, officeId: 22 })).toBeNull()
  expect(configuredReceptorFor(JSON.stringify([{ ...actor, rut }, { ...actor, officeId: 22, rut }]), actor)).toBeNull()
  expect(configuredReceptorFor(JSON.stringify([{ ...actor, rut }, { ...actor, authUserId: randomUUID(), rut }]), actor)).toBeNull()
  expect(configuredReceptorFor('{}', actor)).toBeNull()
})

it('matches a sealed proof only to the issued challenge, actor, office and expected receptor until expiry', async () => {
  const challenge = issueReceptorChallenge(secret, actor, rut, 1000)
  const observed = await browserReceptorProof(rut, challenge.nonce, publicKey)
  expect(receptorCheckRequest.safeParse({ action: 'check', challenge, ...observed }).success).toBe(true)
  expect(observed.proof).not.toContain(rut)
  expect((await browserReceptorProof(rut, challenge.nonce, publicKey)).proof).not.toBe(observed.proof)
  const verify = (changes: { target?: typeof actor; receptor?: string; at?: number; value?: string;
    ticket?: typeof challenge } = {}) =>
    verifyReceptorProof(secret, privateKey, changes.target ?? actor, changes.receptor ?? rut,
      changes.ticket ?? challenge, changes.value ?? observed.proof, changes.at ?? 1050)
  expect(verify()).toBe(true)
  expect(verify({ target: { ...actor, officeId: 22 } })).toBe(false)
  expect(verify({ target: { ...actor, authUserId: randomUUID() } })).toBe(false)
  expect(verify({ receptor: '11111111-1' })).toBe(false)
  expect(verify({ at: challenge.expiresAt })).toBe(false)
  expect(verify({ ticket: { ...challenge, nonce: 'a'.repeat(64) } })).toBe(false)
  const other = await browserReceptorProof('11111111-1', challenge.nonce, publicKey)
  expect(verify({ value: other.proof })).toBe(false)
  const replacement = issueReceptorChallenge(secret, actor, rut, 1000)
  expect(verify({ ticket: replacement })).toBe(false)
  expect(verify({ value: 'A'.repeat(344) })).toBe(false)
})

it('reads exactly one visible official profile heading and exposes only encrypted proof', async () => {
  vi.stubGlobal('__OJV_RECEPTOR_PUBLIC_KEY__', publicKey)
  const heading = { textContent: 'Rut 12.345.678-5', getClientRects: () => [{ width: 100 }] }
  const select = vi.fn(() => [heading])
  vi.stubGlobal('document', { querySelectorAll: select })
  vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }))
  vi.resetModules()
  const { readReceptorProfileProof } = await import('../../browser-extension/ojv/receptor-profile.js')
  const challenge = issueReceptorChallenge(secret, actor, rut)
  const proof = await readReceptorProfileProof(challenge.nonce)
  expect(Object.keys(proof)).toEqual(['proof'])
  expect(verifyReceptorProof(secret, privateKey, actor, rut, challenge, proof.proof)).toBe(true)
  expect(select).toHaveBeenCalledWith('#formMisDatos .cajaContentIzq h4')
  select.mockReturnValue([heading, heading])
  await expect(readReceptorProfileProof(challenge.nonce)).rejects.toMatchObject({ code: 'receptor' })
  select.mockReturnValue([{ ...heading, getClientRects: () => [] }])
  await expect(readReceptorProfileProof(challenge.nonce)).rejects.toMatchObject({ code: 'receptor' })
})
