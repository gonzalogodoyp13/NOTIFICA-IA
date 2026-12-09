import { z } from 'zod'
import { requestOjvBrowser } from './browser-client'
import type { OjvBrowserConfig } from './browser-protocol'
import { receptorChallenge } from './receptor-proof'
import { retiroBrowserProof, retiroBrowserResult, retiroBrowserStep, retiroDispatchTicket } from './retiro-dispatch'
import { retiroLiveAuthorizationRequest, type RetiroLiveAuthorizationRequest, type RetiroLiveSnapshot } from './retiro-operation'

async function authorize<T>(input: RetiroLiveAuthorizationRequest, schema: z.ZodType<T>) {
  const response = await fetch('/api/ojv/retiro-authorization', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(retiroLiveAuthorizationRequest.parse(input)),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result?.ok) throw new Error(result?.error?.message || 'OJV no pudo autorizar este retiro.')
  return schema.parse(result.data)
}

export async function submitReviewedRetiro(snapshot: RetiroLiveSnapshot, config: OjvBrowserConfig, onManualConfirmation: () => void) {
  if (!config.retiroDispatch) throw new Error('El envío de retiros está deshabilitado.')
  const id = crypto.randomUUID()
  const { context } = z.strictObject({ context: z.uuid() }).parse(
    await requestOjvBrowser({ action: 'retirarStart', id, snapshot }, config),
  )
  const attempt = { id, context, snapshot }
  async function evidence(phase: 'prepare' | 'claim') {
    const challenge = await authorize({ action: 'challenge', phase, ...attempt }, receptorChallenge)
    const proof = retiroBrowserProof.parse(await requestOjvBrowser(
      { action: 'retirarProof', phase, id, context, nonce: challenge.nonce }, config,
    ))
    return { challenge, ...proof }
  }
  const { authorization } = await authorize({ action: 'prepare', ...attempt, ...await evidence('prepare') },
    z.object({ authorization: z.string() }))
  const claimEvidence = await evidence('claim')
  let stage: 'claim' | 'journal' = 'claim'
  try {
    const { ticket } = await authorize({ action: 'claim', ...attempt, ...claimEvidence, authorization },
      z.object({ claimed: z.literal(true), ticket: retiroDispatchTicket }))
    const result: z.infer<typeof retiroBrowserResult> = await requestOjvBrowser({ action: 'retirarAssist', ticket }, config, onManualConfirmation)
      .then(value => retiroBrowserResult.parse(value))
      .catch(() => ({ outcome: 'uncertain' as const }))
    stage = 'journal'
    await authorize({ action: 'observe', ...attempt, authorization, outcome: result.outcome },
      z.object({ stage: z.enum(['ACKNOWLEDGED', 'UNCERTAIN']) }))
    if (result.outcome === 'acknowledged') return result
    return { outcome: result.outcome, failedStep: result.failedStep ?? 'extension-response' } as const
  } catch {
    return { outcome: 'uncertain', failedStep: stage } as const
  }
}

export type RetiroFailureStep = z.infer<typeof retiroBrowserStep> | 'claim' | 'extension-response' | 'journal'
