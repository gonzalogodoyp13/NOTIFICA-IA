import { type NextRequest } from 'next/server'
import { ApiError, apiSuccess, parseApiInput, withApiUser } from '@/lib/api/server'
import { runSimulatedRetiro, simulatedRetiroHistory } from '@/lib/ojv/retiro-journal'
import { retiroSimulationRequest } from '@/lib/ojv/retiro-operation'

function simulationEnabled() {
  return process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_OJV_SIMULATION === 'true' &&
    process.env.NEXT_PUBLIC_OJV_DURABLE_SIMULATION === 'true'
}

export function GET(request: NextRequest) {
  if (!simulationEnabled()) return new Response(null, { status: 404 })
  return withApiUser(request, 'ojv.retiro.simulation.history', async user => {
    const response = apiSuccess(await simulatedRetiroHistory(user))
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  })
}

export function POST(request: NextRequest) {
  if (!simulationEnabled()) return new Response(null, { status: 404 })
  return withApiUser(request, 'ojv.retiro.simulation.operation', async user => {
    const secret = process.env.OJV_SIMULATION_AUTH_SECRET
    if (!secret || secret.length < 32) throw new ApiError('SERVICE_UNAVAILABLE', 'Simulación sin configurar.', 503)
    const input = parseApiInput(retiroSimulationRequest, await request.json().catch(() => null))
    const response = apiSuccess(await runSimulatedRetiro(user, input, secret))
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  })
}
