import { afterEach, describe, expect, it, vi } from 'vitest'
import { optimizeDailyRoute } from '@/lib/ruta-del-dia/googleRoutePlanning'
import { durableTarget, enforceFixedStops, saveRouteSchema, type OptimizeRouteInput } from '@/lib/ruta-del-dia/routePlan'

vi.mock('server-only', () => ({}))

const start = { kind: 'office' as const, address: 'Palacio de La Moneda, Santiago, Chile' }
const stops = ['a', 'b', 'c'].map(id => ({ id, point: { placeId: 'place-' + id } }))
const roundTrip: OptimizeRouteInput = { mode: 'fixed', start, finish: { kind: 'start' }, stops }

function withGoogle(...responses: Response[]) {
  vi.stubEnv('GOOGLE_ROUTES_API_KEY', 'server-only-test')
  vi.stubEnv('GOOGLE_MAPS_STATIC_API_KEY', '')
  const fetcher = vi.fn()
  for (const response of responses) fetcher.mockResolvedValueOnce(response)
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Ruta del día optimization', () => {
  it('maps Google indexes to visit stops and keeps the chosen destination fixed', async () => {
    const fetcher = withGoogle(Response.json({
      routes: [{ optimizedIntermediateWaypointIndex: [1, 0], duration: '475.5s', distanceMeters: 8340 }],
    }))
    const result = await optimizeDailyRoute({ ...roundTrip, finish: { kind: 'stop', stopId: 'b' } })

    expect(result).toEqual({ status: 'ready', stopIds: ['c', 'a', 'b'], estimate: { durationSeconds: 475.5, distanceMeters: 8340 } })
    const request = JSON.parse(fetcher.mock.calls[0][1].body)
    expect(request.origin).toEqual({ address: start.address })
    expect(request.destination).toEqual({ placeId: 'place-b' })
    expect(request.intermediates).toEqual([{ placeId: 'place-a' }, { placeId: 'place-c' }])
    expect(fetcher.mock.calls[0][1].headers['X-Goog-FieldMask']).toContain('routes.optimizedIntermediateWaypointIndex')
  })

  it('handles one stop without requiring Google to return optimization indexes', async () => {
    const fetcher = withGoogle(Response.json({ routes: [{ duration: '224s', distanceMeters: 730 }] }))
    expect(await optimizeDailyRoute({ ...roundTrip, stops: stops.slice(0, 1) })).toMatchObject({ status: 'ready', stopIds: ['a'] })
    const body = JSON.parse(fetcher.mock.calls[0][1].body)
    expect(body.optimizeWaypointOrder).toBeUndefined()
    expect(body.destination).toEqual(body.origin)
  })

  it('finds the farthest by driving time and routes the remaining stops back to the office', async () => {
    const fetcher = withGoogle(
      Response.json([
        { destinationIndex: 2, condition: 'ROUTE_EXISTS', duration: '45s', distanceMeters: 550 },
        { destinationIndex: 1, condition: 'ROUTE_EXISTS', duration: '125s', distanceMeters: 350 },
        { condition: 'ROUTE_EXISTS', duration: '85s', distanceMeters: 560 },
      ]),
      Response.json({ routes: [{ optimizedIntermediateWaypointIndex: [1, 0], duration: '240s', distanceMeters: 1700 }] }),
    )
    expect(await optimizeDailyRoute({ ...roundTrip, mode: 'farthest' })).toEqual({
      status: 'ready', stopIds: ['b', 'c', 'a'],
      firstLeg: { durationSeconds: 125, distanceMeters: 350 }, estimate: { durationSeconds: 365, distanceMeters: 2050 },
    })
    expect(fetcher.mock.calls[0][0]).toContain('distanceMatrix/v2:computeRouteMatrix')
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({
      origin: { placeId: 'place-b' }, destination: { address: start.address },
      intermediates: [{ placeId: 'place-a' }, { placeId: 'place-c' }],
    })
  })

  it('identifies a specific unreachable stop and leaves the return-leg request for a retry', async () => {
    const fetcher = withGoogle(Response.json([
      { destinationIndex: 1, condition: 'ROUTE_NOT_FOUND' },
      { condition: 'ROUTE_EXISTS', duration: '85s', distanceMeters: 560 },
    ]))
    expect(await optimizeDailyRoute({ ...roundTrip, mode: 'farthest', stops: stops.slice(0, 2) })).toEqual({ status: 'unreachable', stopIds: ['b'] })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('reports transient failures and invalid permutations without supplying a new order', async () => {
    withGoogle(
      new Response(null, { status: 503 }),
      Response.json({ routes: [{ optimizedIntermediateWaypointIndex: [0, 0, 1], duration: '240s' }] }),
    )

    expect(await optimizeDailyRoute(roundTrip)).toEqual({ status: 'unavailable' })
    expect(await optimizeDailyRoute(roundTrip)).toEqual({ status: 'unavailable' })
  })
})

describe('Ruta del día saved plan', () => {
  const target = { source: 'manual_pin' as const, kind: 'reference' as const, label: 'Pin', point: { coordinates: { latitude: -33.5, longitude: -70.7 } } }
  const planned = [
    { id: 'a', target, visits: [{ diligenciaId: 'd1', candidateId: 'notification:a' }] },
    { id: 'b', target: { ...target, point: { coordinates: { latitude: -33.6, longitude: -70.7 } } }, visits: [{ diligenciaId: 'd2', candidateId: 'recipient:b' }] },
  ]
  const payload = {
    date: '2026-12-02', expectedRevision: null, mode: 'fixed', start, finish: { kind: 'stop', stopId: 'b' },
    firstStopId: null, stops: planned, pending: [{ diligenciaId: 'd2', candidateId: 'recipient:c' }],
  }

  it('keeps fixed endpoints and retains related visits that were left pending', () => {
    expect(saveRouteSchema.parse(payload)).toEqual(payload)
    expect(saveRouteSchema.safeParse({ ...payload, stops: [...planned].reverse() }).success).toBe(false)
    expect(enforceFixedStops([...planned].reverse(), null, { kind: 'stop', stopId: 'b' })).toEqual(planned)
    expect(saveRouteSchema.safeParse({ ...payload, pending: planned[0].visits }).success).toBe(false)
  })

  it('keeps the confirmed Google place ID and user lookup label as the durable destination', () => {
    expect(durableTarget({
      source: 'google_maps', kind: 'address', label: 'Formatted by Google', lookupLabel: 'Address entered by user',
      point: { placeId: 'a-place', coordinates: { latitude: -33.4, longitude: -70.6 } },
    })).toEqual({
      source: 'google_maps', kind: 'address', label: 'Address entered by user', point: { placeId: 'a-place' },
    })
  })
})
