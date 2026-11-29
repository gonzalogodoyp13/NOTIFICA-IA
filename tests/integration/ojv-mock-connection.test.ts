import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import fixture from '@/lib/ojv/mock-credentials.json'
import { OjvConnectorError } from '@/lib/ojv/connector'
import {
  connectOjvMock, removeOjvMockAccount, simulateOjvMockExpiry, updateOjvMockAccount, withOjvMockSession,
} from '@/lib/ojv/mock-session'

vi.mock('server-only', () => ({}))

const fixtures = new Set<string>()
const upstream = vi.fn()
let user: { id: string; officeId: number }
let rejectLogin: boolean

beforeEach(() => {
  user = { id: randomUUID(), officeId: 71 }
  fixtures.clear()
  rejectLogin = false
  upstream.mockReset().mockImplementation(async (url: URL, init: RequestInit) => {
    expect(url.origin).toBe('http://127.0.0.1:4317')
    expect(url.pathname).toBe('/mock/session')
    if (init.method === 'POST') {
      if (rejectLogin) return new Response(null, { status: 401 })
      expect(Object.fromEntries(init.body as URLSearchParams)).toEqual(fixture)
      const token = randomUUID()
      fixtures.add(token)
      return Response.json({ token })
    }
    const token = new Headers(init.headers).get('authorization')?.replace(/^Bearer /, '') ?? ''
    if (init.method === 'DELETE') return new Response(null, { status: fixtures.delete(token) ? 204 : 404 })
    return new Response(null, { status: fixtures.has(token) ? 204 : 401 })
  })
  vi.stubGlobal('fetch', upstream)
})

afterEach(async () => {
  await removeOjvMockAccount(user)
  vi.unstubAllGlobals()
})

describe('OJV mock connection', () => {
  it('verifies enrollment, reuses a valid session and signs in again after expiry', async () => {
    expect(await connectOjvMock(user)).toEqual({ status: 'unconfigured' })
    expect(upstream).not.toHaveBeenCalled()
    await expect(updateOjvMockAccount(user, { ...fixture, password: 'wrong-fixture' })).rejects.toMatchObject({ status: 401 })
    expect(upstream).not.toHaveBeenCalled()
    expect(await updateOjvMockAccount(user, fixture)).toEqual({ status: 'connected', maskedRut: '••••9999' })
    expect(await connectOjvMock(user)).toMatchObject({ status: 'connected' })
    expect(await connectOjvMock({ ...user, officeId: 72 })).toEqual({ status: 'unconfigured' })
    expect(upstream.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)

    await simulateOjvMockExpiry(user)
    expect(await connectOjvMock(user)).toMatchObject({ status: 'connected' })
    expect(upstream.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(2)
    expect(await removeOjvMockAccount(user)).toEqual({ status: 'unconfigured' })
    expect(await connectOjvMock(user)).toEqual({ status: 'unconfigured' })
  })

  it('shares one new login across concurrent denied requests', async () => {
    await updateOjvMockAccount(user, fixture)
    await simulateOjvMockExpiry(user)
    const read = async (token: string) => {
      if (!fixtures.has(token)) throw new OjvConnectorError(401)
      return token
    }
    const [first, second] = await Promise.all([withOjvMockSession(user, read), withOjvMockSession(user, read)])
    expect(first).toBe(second)
    expect(upstream.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(2)
  })

  it('stops retrying a password OJV rejected until setup succeeds again', async () => {
    await updateOjvMockAccount(user, fixture)
    await simulateOjvMockExpiry(user)
    rejectLogin = true
    expect(await connectOjvMock(user)).toMatchObject({ status: 'rejected' })
    const requests = upstream.mock.calls.length
    expect(await connectOjvMock(user)).toMatchObject({ status: 'rejected' })
    expect(upstream).toHaveBeenCalledTimes(requests)
    rejectLogin = false
    expect(await updateOjvMockAccount(user, fixture)).toMatchObject({ status: 'connected' })
  })
})
