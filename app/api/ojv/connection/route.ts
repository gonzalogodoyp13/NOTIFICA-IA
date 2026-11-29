import { NextRequest } from 'next/server'
import { z } from 'zod'

import { ApiError, apiFailure, apiSuccess, parseApiInput, withApiUser } from '@/lib/api/server'
import { isOjvMockEnabled, OjvConnectorError } from '@/lib/ojv/connector'
import { connectOjvMock, removeOjvMockAccount, simulateOjvMockExpiry, updateOjvMockAccount } from '@/lib/ojv/mock-session'

const actionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('connect') }),
  z.strictObject({ action: z.literal('remove') }),
  z.strictObject({ action: z.literal('expire') }),
  z.strictObject({
    action: z.literal('save'),
    rut: z.string().regex(/^\d{7,8}$/),
    password: z.string().min(1).max(80),
  }),
])

export async function POST(request: NextRequest) {
  if (!isOjvMockEnabled()) return new Response(null, { status: 404 })

  return withApiUser(request, 'post.ojv.mock.lookup', async user => {
    const action = parseApiInput(actionSchema, await request.json().catch(() => null))
    try {
      switch (action.action) {
        case 'connect':
          return apiSuccess(await connectOjvMock(user))
        case 'save':
          return apiSuccess(await updateOjvMockAccount(user, { rut: action.rut, password: action.password }))
        case 'remove':
          return apiSuccess(await removeOjvMockAccount(user))
        case 'expire':
          await simulateOjvMockExpiry(user)
          return apiSuccess(null)
      }
    } catch (error) {
      if (!(error instanceof OjvConnectorError)) throw error
      if (error.status === 401) {
        return apiFailure(new ApiError('UNAUTHORIZED', 'OJV rechazó las credenciales de prueba.', 401))
      }
      return apiSuccess({ status: 'unavailable' })
    }
  })
}
