import { createHash, createHmac, randomUUID, type KeyObject } from 'node:crypto'
import { Prisma, type OjvRetiroStage } from '@prisma/client'
import { ApiError, type ApiUser } from '@/lib/api/server'
import { prisma } from '@/lib/prisma'
import { retiroDigest, retiroLiveDigest, signDispatchTicket, signLiveRetiro, signSimulatedRetiro, verifyLiveRetiro,
  verifySimulatedRetiro } from './retiro-authorization'
import { isSyntheticRetiro, type RetiroLiveAuthorizationRequest, type RetiroSimulationRequest } from './retiro-operation'
import { issueReceptorChallenge, verifyReceptorProof } from './receptor-check'

const mode = 'simulation'
const claimWindow = 120_000
const responseWindow = 60_000
const scopeFor = (user: ApiUser) => ({ officeId: user.officeId, actorId: user.id, mode })
const conflict = () => new ApiError('CONFLICT', 'El intento cambió o existe un envío sin resolver. Actualiza el historial.', 409)
const duplicate = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'

const publicFields = {
  id: true, stage: true, snapshot: true, createdAt: true, updatedAt: true, expiresAt: true,
  events: { orderBy: { createdAt: 'asc' as const }, select: { stage: true, evidence: true, createdAt: true } },
} satisfies Prisma.OjvRetiroOperationSelect

async function advance(
  tx: Prisma.TransactionClient,
  where: Prisma.OjvRetiroOperationWhereInput & { id: string },
  stage: OjvRetiroStage,
  evidence?: string,
) {
  const result = await tx.ojvRetiroOperation.updateMany({ where, data: { stage } })
  if (result.count !== 1) return false
  await tx.ojvRetiroEvent.create({ data: { operationId: where.id, stage, evidence } })
  return true
}

export async function authorizeLiveRetiro(
  user: ApiUser,
  request: RetiroLiveAuthorizationRequest,
  config: { rut: string; secret: string; privateKey: string; dispatchKey?: KeyObject },
  clock = Date.now,
) {
  const { rut, secret, privateKey } = config
  const { id, context, snapshot } = request
  const where = { id, officeId: user.officeId, actorId: user.id, mode: 'live' }
  const digest = retiroLiveDigest(snapshot)
  // Keep the court account identifier out of the operation journal.
  const receptor = createHmac('sha256', secret).update(`ojv-receptor-v1:${rut}`).digest('hex')
  const phase = request.action === 'challenge' ? request.phase : request.action
  const purpose = JSON.stringify(['live-retiro-v1', phase, id, context, digest])
  const now = clock()
  const scoped = { ...where, contextHash: createHash('sha256').update(context).digest('hex'), receptor, digest }
  if (request.action === 'challenge') return issueReceptorChallenge(secret, user, rut, now, purpose)
  if (request.action === 'observe') {
    return await prisma.$transaction(async tx => {
      const current = await tx.ojvRetiroOperation.findFirst({ where: scoped, select: { expiresAt: true, stage: true } })
      if (!current || !verifyLiveRetiro(secret, { ...where, receptor, digest, context, expiresAt: current.expiresAt.getTime() },
        request.authorization, now)) throw conflict()
      const stage = request.outcome === 'acknowledged' ? 'ACKNOWLEDGED' : 'UNCERTAIN'
      if (current.stage !== stage && !await advance(tx, { ...scoped, stage: 'DISPATCHED' }, stage)) throw conflict()
      return { stage }
    })
  }
  if (!verifyReceptorProof(secret, privateKey, user, rut, request.challenge, request.proof, now, purpose)) {
    throw new ApiError('FORBIDDEN', 'El receptor OJV no coincide o la comprobación venció.', 403)
  }

  try {
    if (request.action === 'prepare') {
      const { assignments, ...target } = snapshot
      const data = {
        ...scoped, expiresAt: new Date(now + claimWindow),
        snapshot: { ...target, assignments: assignments.map(({ party, action }) => ({ party, action })) },
      }
      // A used challenge cannot be exchanged for a fresh grant for the same attempt.
      const prepared = await prisma.ojvRetiroOperation.create({
        data: { ...data, events: { create: { stage: 'PREPARED' } } }, select: { expiresAt: true },
      })
      const expiresAt = prepared.expiresAt.getTime()
      return { authorization: signLiveRetiro(secret, { ...where, receptor, context, digest, expiresAt }), expiresAt }
    }

    return await prisma.$transaction(async tx => {
      const current = await tx.ojvRetiroOperation.findFirst({ where: scoped, select: { expiresAt: true } })
      if (!current) throw conflict()
      const expiresAt = current.expiresAt.getTime()
      const claimedAt = clock()
      if (!verifyLiveRetiro(secret, { ...where, receptor, context, digest, expiresAt }, request.authorization, claimedAt) ||
        request.challenge.expiresAt <= claimedAt ||
        !await advance(tx, { ...scoped, stage: 'PREPARED', expiresAt: { gt: new Date(claimedAt) } }, 'DISPATCHED')) {
        throw conflict()
      }
      const ticket = config.dispatchKey ? signDispatchTicket({ id, context, digest,
        proofDigest: createHash('sha256').update(request.proof).digest('hex'),
        expiresAt: Math.min(expiresAt, claimedAt + 90_000),
      }, config.dispatchKey) : undefined
      return { claimed: true, ...(ticket && { ticket }) }
    })
  } catch (error) {
    if (duplicate(error)) throw conflict()
    throw error
  }
}

export async function simulatedRetiroHistory(user: ApiUser, now = new Date()) {
  const scope = scopeFor(user)
  const updatedAt = { lte: new Date(now.getTime() - responseWindow) }
  const dispatched = await prisma.ojvRetiroOperation.findFirst({
    where: { ...scope, stage: 'DISPATCHED', updatedAt }, select: { id: true },
  })
  if (dispatched) await prisma.$transaction(tx => advance(tx,
    { ...scope, id: dispatched.id, stage: 'DISPATCHED', updatedAt }, 'UNCERTAIN',
    'La conexión se interrumpió antes de observar una respuesta.'))
  const operations = await prisma.ojvRetiroOperation.findMany({
    where: { ...scope, NOT: { stage: 'PREPARED', expiresAt: { lte: now } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20, select: publicFields,
  })
  const unsettled = await prisma.ojvRetiroOperation.findFirst({
    where: { ...scope, stage: { in: ['DISPATCHED', 'UNCERTAIN'] } }, select: publicFields,
  })
  return { refreshedAt: now, operations, unsettled }
}

export async function runSimulatedRetiro(user: ApiUser, request: RetiroSimulationRequest, secret: string) {
  const where = { ...scopeFor(user), id: request.id }
  const receptor = `simulation:${user.id}`
  const now = new Date()

  try {
    if (request.action === 'cancel') {
      return await prisma.$transaction(async tx => {
        const changed = await advance(tx, { ...where, stage: 'PREPARED' }, 'CANCELLED')
        const current = await tx.ojvRetiroOperation.findFirst({ where, select: publicFields })
        if (!current) throw new ApiError('NOT_FOUND', 'No se encontró el intento en tu oficina.', 404)
        if (!changed && current.stage !== 'CANCELLED') throw conflict()
        return current
      })
    }

    if (request.action === 'reconcile') {
      return await prisma.$transaction(async tx => {
        const current = await tx.ojvRetiroOperation.findFirst({
          where, select: { stage: true, simulationReceipt: { select: { reference: true } } },
        })
        if (!current) throw new ApiError('NOT_FOUND', 'No se encontró el intento en tu oficina.', 404)
        if (current.simulationReceipt) await advance(tx,
          { ...where, stage: { in: ['DISPATCHED', 'UNCERTAIN', 'ACKNOWLEDGED'] } }, 'VERIFIED',
          'La consulta del simulador encontró el comprobante del intento.')
        return tx.ojvRetiroOperation.findFirstOrThrow({ where, select: publicFields })
      })
    }

    const contextHash = createHash('sha256').update(request.context).digest('hex')
    if (request.action === 'prepare') {
      if (!isSyntheticRetiro(request.snapshot)) {
        throw new ApiError('VALIDATION_ERROR', 'Usa la causa ficticia C-77-2099 para simular un retiro.', 400)
      }
      const digest = retiroDigest(request.snapshot)
      const { assignments, ...target } = request.snapshot
      const data = {
        ...where, receptor, contextHash, digest, expiresAt: new Date(now.getTime() + claimWindow),
        snapshot: { ...target, assignments: assignments.map(({ party, action }) => ({ party, action })) },
      }
      const prepared = await prisma.ojvRetiroOperation.create({
        data: { ...data, events: { create: { stage: 'PREPARED' } } },
      }).catch(async error => {
        if (!duplicate(error)) throw error
        return prisma.ojvRetiroOperation.findFirst({ where })
      })
      if (!prepared || prepared.stage !== 'PREPARED' || prepared.contextHash !== contextHash ||
        prepared.digest !== digest || prepared.expiresAt <= now) throw conflict()
      const expiresAt = prepared.expiresAt.getTime()
      return { authorization: signSimulatedRetiro(secret, {
        ...where, receptor, context: request.context, digest, expiresAt,
      }), expiresAt }
    }

    return await prisma.$transaction(async tx => {
      const scoped = { ...where, contextHash }
      // Serialize observations before checking for an existing synthetic receipt.
      if (request.action === 'observe') await tx.$queryRaw`
        SELECT "id" FROM "ojv_retiro_operations"
        WHERE "id" = ${scoped.id}::uuid AND "officeId" = ${scoped.officeId} AND "actorId" = ${scoped.actorId}
          AND "mode" = ${scoped.mode} AND "contextHash" = ${scoped.contextHash}
        FOR UPDATE
      `
      const current = await tx.ojvRetiroOperation.findFirst({
        where: scoped, include: { simulationReceipt: { select: { reference: true } } },
      })
      if (!current) throw new ApiError('NOT_FOUND', 'No se encontró el intento en esta sesión.', 404)
      if (request.action === 'claim') {
        const digest = retiroDigest(request.snapshot)
        if (digest !== current.digest || current.receptor !== receptor || !verifySimulatedRetiro(secret, {
          ...where, receptor, context: request.context, digest, expiresAt: current.expiresAt.getTime(),
        }, request.authorization, now.getTime())) throw conflict()
        if (!await advance(tx, { ...scoped, stage: 'PREPARED', expiresAt: { gt: now } }, 'DISPATCHED')) {
          throw conflict()
        }
      } else {
        const result = request.result === 'lost-success' ? 'uncertain' : request.result
        const stage = { acknowledged: 'ACKNOWLEDGED', rejected: 'REJECTED', uncertain: 'UNCERTAIN' } as const
        const evidence = {
          acknowledged: 'El simulador confirmó la recepción del retiro.',
          rejected: 'El simulador rechazó el retiro.',
          uncertain: 'El simulador no recibió una respuesta concluyente.',
        }
        const next = stage[result]
        const received = request.result === 'acknowledged' || request.result === 'lost-success'
        if (current.simulationReceipt && result === 'rejected') throw conflict()
        if (current.stage !== next) {
          const from = next === 'UNCERTAIN' ? ['DISPATCHED'] as const : ['DISPATCHED', 'UNCERTAIN'] as const
          const changed = await advance(tx, { ...scoped, stage: { in: [...from] } }, next, evidence[result])
          if (!changed) {
            const latest = await tx.ojvRetiroOperation.findFirst({ where: scoped, select: { stage: true } })
            if (latest?.stage !== next) throw conflict()
          }
        }
        if (received && !current.simulationReceipt) {
          // The synthetic portal records this separately from the observed response.
          await tx.ojvRetiroSimulationReceipt.createMany({
            data: { operationId: scoped.id, reference: randomUUID() }, skipDuplicates: true,
          })
        }
      }
      return tx.ojvRetiroOperation.findFirstOrThrow({ where: scoped, select: publicFields })
    })
  } catch (error) {
    if (duplicate(error)) throw conflict()
    throw error
  }
}
