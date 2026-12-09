import type { NextRequest } from 'next/server'
import { createPrivateKey } from 'node:crypto'
import { ApiError, apiSuccess, parseApiInput, withApiUser } from '@/lib/api/server'
import { getOjvBrowserConfig } from '@/lib/ojv/browser-config'
import { configuredReceptorFor } from '@/lib/ojv/receptor-check'
import { authorizeLiveRetiro } from '@/lib/ojv/retiro-journal'
import { retiroLiveAuthorizationRequest } from '@/lib/ojv/retiro-operation'

export function POST(request: NextRequest) {
  if (process.env.NODE_ENV !== 'development' || process.env.OJV_RETIRO_AUTHORIZATION_ENABLED !== 'true' ||
    !getOjvBrowserConfig()?.receptorCheck) return new Response(null, { status: 404 })
  return withApiUser(request, 'ojv.retiro.authorize', async actor => {
    const input = parseApiInput(retiroLiveAuthorizationRequest, await request.json().catch(() => null))
    const secret = process.env.OJV_RECEPTOR_CHECK_SECRET?.trim()
    const privateKey = process.env.OJV_RECEPTOR_CHECK_PRIVATE_KEY?.trim()
    if (!secret || secret.length < 32 || !privateKey) throw new ApiError('SERVICE_UNAVAILABLE', 'La autorización OJV no está configurada.', 503)
    const rut = configuredReceptorFor(process.env.OJV_RECEPTOR_BINDINGS, actor)
    if (!rut) throw new ApiError('FORBIDDEN', 'Tu cuenta de Notifica IA no tiene un receptor OJV asignado en esta oficina.', 403)
    const encodedDispatchKey = process.env.OJV_RETIRO_DISPATCH_PRIVATE_KEY?.trim()
    const dispatchKey = encodedDispatchKey
      ? createPrivateKey({ key: Buffer.from(encodedDispatchKey, 'base64'), format: 'der', type: 'pkcs8' }) : undefined
    if (dispatchKey?.asymmetricKeyType !== 'ed25519') {
      throw new ApiError('SERVICE_UNAVAILABLE', 'El envío de retiros no está configurado.', 503)
    }
    const response = apiSuccess(await authorizeLiveRetiro(actor, input, { rut, secret, privateKey, dispatchKey }))
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  })
}
