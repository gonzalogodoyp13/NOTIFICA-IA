import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ApiUser } from '@/lib/api/server'
import { retiroDigest, signSimulatedRetiro, verifySimulatedRetiro } from '@/lib/ojv/retiro-authorization'
import { browserReceptorProof } from '@/lib/ojv/receptor-proof'
import { issueReceptorChallenge } from '@/lib/ojv/receptor-check'
import { verifyDispatchTicket } from '@/lib/ojv/retiro-dispatch'
import { estimatedRetiroDate, isSyntheticRetiro, retiroSimulationRequest, type RetiroSnapshot } from '@/lib/ojv/retiro-operation'

vi.mock('@/lib/api/server', () => ({
  ApiError: class extends Error {
    constructor(public code: string, message: string, public status: number) { super(message) }
  },
}))

const databaseUrl = process.env.OJV_JOURNAL_TEST_DATABASE_URL
vi.mock('@/lib/prisma', async () => {
  const { PrismaClient } = await import('@prisma/client')
  return { prisma: new PrismaClient({ datasourceUrl: process.env.OJV_JOURNAL_TEST_DATABASE_URL }) }
})

const secret = 'a-secret-for-this-disposable-test-suite'
const snapshot: RetiroSnapshot = {
  matter: 'Civil', rit: 'C-77-2099-D', court: 'Tribunal de ejemplo', book: '1 Principal',
  portalDate: '19-11-2099',
  assignments: [{ row: randomUUID(), party: 'DDO. Prueba', action: 'Embargo' }],
}

it('binds simulated authorization to scope, receptor, reviewed payload, expiry and context', () => {
  const binding = {
    id: randomUUID(), officeId: 11, actorId: 'actor', receptor: 'simulation:actor',
    context: randomUUID(), digest: retiroDigest(snapshot), expiresAt: 2000,
  }
  const signature = signSimulatedRetiro(secret, binding)
  expect(verifySimulatedRetiro(secret, binding, signature, 1999)).toBe(true)
  expect(verifySimulatedRetiro(secret, binding, signature, 2000)).toBe(false)
  for (const change of [
    { id: randomUUID() }, { officeId: 22 }, { actorId: 'another' }, { receptor: 'simulation:another' },
    { context: randomUUID() }, { digest: retiroDigest({ ...snapshot, book: '2 Apremio' }) }, { expiresAt: 2001 },
  ]) expect(verifySimulatedRetiro(secret, { ...binding, ...change }, signature, 1000)).toBe(false)
})

it('accepts synthetic data, distinguishes two identical rows, and rejects unrelated commands and targets', () => {
  const prepare = { action: 'prepare', id: randomUUID(), context: randomUUID(), snapshot }
  expect(retiroSimulationRequest.safeParse(prepare).success).toBe(true)
  expect(retiroSimulationRequest.safeParse({ ...prepare, documentId: randomUUID() }).success).toBe(false)
  expect(retiroSimulationRequest.safeParse({ ...prepare, action: 'submitRetiro' }).success).toBe(false)
  expect(isSyntheticRetiro({ ...snapshot, court: 'Otro tribunal' })).toBe(false)
  expect(isSyntheticRetiro({ ...snapshot, rit: 'C-1234-2026' })).toBe(false)
  const repeated = { ...snapshot, assignments: [...snapshot.assignments, { ...snapshot.assignments[0], row: randomUUID() }] }
  expect(retiroSimulationRequest.safeParse({ ...prepare, snapshot: repeated }).success).toBe(true)
  expect(retiroDigest(repeated)).not.toBe(retiroDigest(snapshot))
  expect(retiroSimulationRequest.safeParse({
    ...prepare, snapshot: { ...snapshot, assignments: [...snapshot.assignments, ...snapshot.assignments] },
  }).success).toBe(false)
})

it('estimates a calendar date from the source date without fabricating a time', () => {
  const expected = new Intl.DateTimeFormat('es-CL', { dateStyle: 'short', timeZone: 'UTC' })
    .format(new Date('2027-01-11'))
  expect(estimatedRetiroDate('28/12/2026')).toBe(expected)
  expect(estimatedRetiroDate('2026-12-28')).toBe(expected)
  expect(estimatedRetiroDate('30/02/2026')).toBeNull()
  expect(estimatedRetiroDate('2026-12-28 11:58:00')).toBeNull()
})

describe.skipIf(!databaseUrl)('Retiro journal with a disposable PostgreSQL database', () => {
  let prisma: typeof import('@/lib/prisma').prisma
  let journal: typeof import('@/lib/ojv/retiro-journal')
  let actor: ApiUser
  let other: ApiUser
  let colleague: ApiUser
  const newAttempt = () => ({ id: randomUUID(), context: randomUUID() })
  const run = (request: Parameters<typeof journal.runSimulatedRetiro>[1], user = actor) =>
    journal.runSimulatedRetiro(user, request, secret)

  beforeAll(async () => {
    const url = new URL(databaseUrl!)
    if (url.hostname !== '127.0.0.1' || url.pathname !== '/ojv_retiro_test') {
      throw new Error('Run this suite only against the disposable loopback ojv_retiro_test database.')
    }
    ;({ prisma } = await import('@/lib/prisma'))
    journal = await import('@/lib/ojv/retiro-journal')
    const office = await prisma.office.create({ data: { nombre: 'OJV fixture' }, select: { id: true } })
    const otherOffice = await prisma.office.create({ data: { nombre: 'OJV fixture 2' }, select: { id: true } })
    async function createActor(officeId: number): Promise<ApiUser> {
      const user = await prisma.user.create({ data: {
        authUserId: randomUUID(), email: `${randomUUID()}@example.invalid`, officeName: 'OJV fixture', officeId,
      } })
      return { ...user, officeCacheRevision: 1 }
    }
    actor = await createActor(office.id)
    other = await createActor(otherOffice.id)
    colleague = await createActor(office.id)
  })

  afterAll(async () => { await prisma?.$disconnect() })

  it('requires a fresh scoped profile check and allows only one live authorization claim', async () => {
    const keys = generateKeyPairSync('rsa', { modulusLength: 2048,
      publicKeyEncoding: { format: 'der', type: 'spki' }, privateKeyEncoding: { format: 'der', type: 'pkcs8' },
    })
    const rut = '12345678-5'
    const dispatch = generateKeyPairSync('ed25519')
    const config = { rut, secret, privateKey: keys.privateKey.toString('base64'), dispatchKey: dispatch.privateKey }
    let now = Date.now()
    const runLive = (input: Parameters<typeof journal.authorizeLiveRetiro>[1], user = actor) =>
      journal.authorizeLiveRetiro(user, input, config, () => now)
    const attempt = { ...newAttempt(), snapshot: { ...snapshot, corteId: '1', tribunalId: '2' } }
    async function evidence(challenge: ReturnType<typeof issueReceptorChallenge>, receptor = rut) {
      return { challenge, ...await browserReceptorProof(receptor, challenge.nonce, keys.publicKey.toString('base64')) }
    }
    async function forPhase(phase: 'prepare' | 'claim') {
      const challenge = await runLive({ action: 'challenge', phase, ...attempt })
      if (!('signature' in challenge)) throw new Error('Missing profile challenge')
      return evidence(challenge)
    }
    const profile = await evidence(issueReceptorChallenge(secret, actor, rut, now))
    await expect(runLive({ action: 'prepare', ...attempt, ...profile })).rejects.toMatchObject({ status: 403 })
    const prepare = { action: 'prepare', ...attempt, ...await forPhase('prepare') } as const
    await expect(runLive(prepare, other)).rejects.toMatchObject({ status: 403 })
    await expect(runLive({ ...prepare, ...await evidence(prepare.challenge, '11111111-1') })).rejects.toMatchObject({ status: 403 })
    const grant = await runLive(prepare)
    if (!('authorization' in grant)) throw new Error('Missing Retiro authorization')
    await expect(runLive(prepare)).rejects.toMatchObject({ status: 409 })
    const claim = { ...prepare, action: 'claim', authorization: grant.authorization } as const
    await expect(runLive(claim)).rejects.toMatchObject({ status: 403 })
    const oldProof = await forPhase('claim')
    now = oldProof.challenge.expiresAt
    await expect(runLive({ ...claim, ...oldProof })).rejects.toMatchObject({ status: 403 })
    const valid = { ...claim, ...await forPhase('claim') }
    await expect(runLive({ ...valid, snapshot: { ...valid.snapshot, tribunalId: '3' } })).rejects.toMatchObject({ status: 403 })
    const results = await Promise.allSettled([runLive(valid), runLive(valid)])
    const successful = results.filter(result => result.status === 'fulfilled')
    expect(successful).toHaveLength(1)
    const claimResult = successful[0].value
    if (!('ticket' in claimResult) || !claimResult.ticket) throw new Error('Missing signed dispatch receipt')
    expect(await verifyDispatchTicket(claimResult.ticket,
      dispatch.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), now)).toBe(true)
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
    const operation = await prisma.ojvRetiroOperation.findUniqueOrThrow({
      where: { id: attempt.id }, include: { events: true },
    })
    expect(operation.stage).toBe('DISPATCHED')
    expect(operation.receptor).not.toContain(rut)
    expect(operation.events.map(event => event.stage).sort()).toEqual(['DISPATCHED', 'PREPARED'])
    const observe = { ...attempt, action:'observe', authorization:grant.authorization, outcome:'acknowledged' } as const
    await expect(runLive(observe, other)).rejects.toMatchObject({ status:409 })
    await expect(runLive(observe)).resolves.toEqual({ stage:'ACKNOWLEDGED' })
  })

  async function prepare(attempt = newAttempt(), user = actor) {
    const prepared = await run({ action: 'prepare', ...attempt, snapshot }, user)
    if (!('authorization' in prepared)) throw new Error('Missing authorization')
    return { action: 'claim', ...attempt, snapshot, authorization: prepared.authorization } as const
  }

  it('cancels across reload and enforces actor, office, context and payload', async () => {
    const claim = await prepare()
    await expect(run(claim, other)).rejects.toMatchObject({ status: 404 })
    await expect(run(claim, colleague)).rejects.toMatchObject({ status: 404 })
    await expect(run({ ...claim, context: randomUUID() })).rejects.toMatchObject({ status: 404 })
    await expect(run({ ...claim, snapshot: { ...snapshot, book: '2 Apremio' } })).rejects.toMatchObject({ status: 409 })
    await expect(journal.simulatedRetiroHistory(other)).resolves.toMatchObject({ operations: [], unsettled: null })
    await expect(run({ action: 'cancel', id: claim.id })).resolves.toMatchObject({ stage: 'CANCELLED' })
    await expect(run(claim)).rejects.toMatchObject({ status: 409 })
  })

  it('allows one concurrent claim and reconciles a lost success after a reload', async () => {
    const first = await prepare()
    const second = await prepare()
    const results = await Promise.allSettled([run(first), run(second)])
    expect(results.filter(x => x.status === 'fulfilled')).toHaveLength(1)
    expect(results.find(x => x.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
    const winner = results[0].status === 'fulfilled' ? first : second
    const waiting = winner === first ? second : first
    await expect(run(winner)).rejects.toMatchObject({ status: 409 })
    await expect(run({ action: 'observe', id: winner.id, context: winner.context, result: 'lost-success' }))
      .resolves.toMatchObject({ stage: 'UNCERTAIN' })
    await expect(run(waiting)).rejects.toMatchObject({ status: 409 })
    await expect(journal.simulatedRetiroHistory(actor)).resolves.toMatchObject({ unsettled: { id: winner.id } })
    await expect(run({ action: 'reconcile', id: winner.id }, colleague)).rejects.toMatchObject({ status: 404 })
    await expect(run({ action: 'reconcile', id: winner.id })).resolves.toMatchObject({
      stage: 'VERIFIED', events: expect.arrayContaining([{ stage: 'UNCERTAIN', evidence: expect.any(String), createdAt: expect.any(Date) }]),
    })
    // The same assignments can be intentionally submitted from a new review.
    const repeated = await prepare()
    await expect(run(repeated)).resolves.toMatchObject({ stage: 'DISPATCHED' })
    const acknowledgement = { action: 'observe', id: repeated.id, context: repeated.context, result: 'acknowledged' } as const
    await expect(run(acknowledgement)).resolves.toMatchObject({ stage: 'ACKNOWLEDGED' })
    await expect(run(acknowledgement)).resolves.toMatchObject({ stage: 'ACKNOWLEDGED' })
    await expect(run({ action: 'reconcile', id: repeated.id })).resolves.toMatchObject({ stage: 'VERIFIED' })
  })

  it('recovers an abandoned dispatch and preserves an explicit rejection', async () => {
    const claim = await prepare()
    await run(claim)
    const later = new Date(Date.now() + 61_000)
    await expect(journal.simulatedRetiroHistory(actor, later)).resolves.toMatchObject({
      unsettled: { id: claim.id, stage: 'UNCERTAIN' },
    })
    await expect(run({ action: 'reconcile', id: claim.id })).resolves.toMatchObject({ stage: 'UNCERTAIN' })
    await expect(run({ action: 'observe', id: claim.id, context: claim.context, result: 'rejected' }))
      .resolves.toMatchObject({ stage: 'REJECTED' })
    await expect(journal.simulatedRetiroHistory(actor)).resolves.toMatchObject({ unsettled: null })
  })
})
