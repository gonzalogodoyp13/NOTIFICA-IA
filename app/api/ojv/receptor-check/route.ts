import type { NextRequest } from 'next/server'
import { ApiError, apiSuccess, parseApiInput, withApiUser } from '@/lib/api/server'
import { getOjvBrowserConfig } from '@/lib/ojv/browser-config'
import { configuredReceptorFor, issueReceptorChallenge, verifyReceptorProof } from '@/lib/ojv/receptor-check'
import { receptorCheckRequest } from '@/lib/ojv/receptor-proof'

export function POST(request: NextRequest) {
  if (!getOjvBrowserConfig()?.receptorCheck) return new Response(null, { status: 404 })
  return withApiUser(request, 'ojv.receptor.check', async actor => {
    const input = parseApiInput(receptorCheckRequest, await request.json().catch(() => null))
    const secret = process.env.OJV_RECEPTOR_CHECK_SECRET?.trim()
    const privateKey = process.env.OJV_RECEPTOR_CHECK_PRIVATE_KEY?.trim()
    if (!secret || secret.length < 32 || !privateKey) throw new ApiError('SERVICE_UNAVAILABLE', 'La comprobación del receptor no está configurada.', 503)
    const rut = configuredReceptorFor(process.env.OJV_RECEPTOR_BINDINGS, actor)
    if (!rut) throw new ApiError('FORBIDDEN', 'Tu cuenta de Notifica IA no tiene un receptor OJV asignado en esta oficina.', 403)
    const response = input.action === 'challenge'
      ? apiSuccess(issueReceptorChallenge(secret, actor, rut))
      : apiSuccess({ match: verifyReceptorProof(secret, privateKey, actor, rut, input.challenge, input.proof) })
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  })
}
