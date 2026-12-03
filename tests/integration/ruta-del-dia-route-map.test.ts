import { afterEach, describe, expect, it, vi } from 'vitest'
import { getStaticMapConfig, staticRouteMapUrl } from '@/lib/ruta-del-dia/routeMap'
import { optimizeDailyRoute, previewDailyRouteMap } from '@/lib/ruta-del-dia/googleRoutePlanning'
import type { OptimizeRouteInput } from '@/lib/ruta-del-dia/routePlan'

vi.mock('server-only', () => ({}))

const input: OptimizeRouteInput = {
  mode: 'fixed',
  start: { kind: 'office', address: 'Plaza de Armas, Santiago' },
  finish: { kind: 'start' },
  stops: ['a', 'b'].map(id => ({ id, point: { placeId: 'place-' + id } })),
}
const leg = (latitude: number) => ({
  startLocation: { latLng: { latitude: -33.4, longitude: -70.6 } },
  endLocation: { latLng: { latitude, longitude: -70.7 } },
})
const googleRoute = (polyline: string, legs = [leg(-33.41), leg(-33.43), leg(-33.4)], indexes?: number[]) =>
  Response.json({ routes: [{ duration: '500s', distanceMeters: 7300, polyline: { encodedPolyline: polyline }, legs, optimizedIntermediateWaypointIndex: indexes }] })

function mockGoogle(...responses: Response[]) {
  vi.stubEnv('GOOGLE_ROUTES_API_KEY', 'routes-private-test-key')
  vi.stubEnv('GOOGLE_MAPS_STATIC_API_KEY', 'static-public-test-key')
  vi.stubEnv('GOOGLE_MAPS_STATIC_SIGNING_SECRET', '')
  const mock = vi.fn()
  for (const response of responses) mock.mockResolvedValueOnce(response)
  vi.stubGlobal('fetch', mock)
  return mock
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('Ruta del día actual road map', () => {
  it('uses a grayscale street map, blue route geometry and only the image key', () => {
    const secret = Buffer.from('fixture-signing-secret').toString('base64url')
    const output = staticRouteMapUrl({
      polylines: ['_query?@\\', 'return-line'], start: { latitude: -33.4, longitude: -70.6 },
      stops: [{ latitude: -33.47, longitude: -70.66 }],
    }, { key: 'image-test-key', secret })
    const url = new URL(output!)

    expect(url.origin + url.pathname).toBe('https://maps.googleapis.com/maps/api/staticmap')
    expect(url.searchParams.getAll('style')).toContain('feature:all|element:all|saturation:-100')
    expect(url.searchParams.getAll('path')).toEqual(['weight:5|color:0x2563eb|enc:_query?@\\', 'weight:5|color:0x2563eb|enc:return-line'])
    expect(url.searchParams.getAll('markers')[1]).toContain('label:1|-33.470000,-70.660000')
    expect(url.searchParams.get('key')).toBe('image-test-key')
    expect(url.searchParams.get('signature')).toBeTruthy()
    expect(output).not.toContain(secret)
  })

  it('previews real roads in the current order without asking Google to reorder the stops', async () => {
    const mock = mockGoogle(googleRoute('ordered-road-line'))
    const request = { ...input, finish: { kind: 'stop' as const, stopId: 'b' } }
    const url = new URL((await previewDailyRouteMap(request))!)
    const call = mock.mock.calls[0][1]

    expect(JSON.parse(call.body)).toMatchObject({
      intermediates: [{ placeId: 'place-a' }], destination: { placeId: 'place-b' }, polylineEncoding: 'ENCODED_POLYLINE',
    })
    expect(JSON.parse(call.body)).not.toHaveProperty('optimizeWaypointOrder')
    expect(call.headers['X-Goog-FieldMask']).toContain('routes.polyline.encodedPolyline')
    expect(url.searchParams.get('path')).toContain('ordered-road-line')
    expect(url.searchParams.getAll('markers')).toHaveLength(3)
    expect(call.headers['X-Goog-Api-Key']).toBe('routes-private-test-key')
    expect(url.href).not.toContain('routes-private-test-key')
  })

  it('draws the optimized route from the original calculation without requesting a second route', async () => {
    const mock = mockGoogle(googleRoute('optimized-road-line', undefined, [1, 0]))

    const result = await optimizeDailyRoute(input)
    expect(mock).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ status: 'ready', stopIds: ['b', 'a'], mapUrl: expect.stringContaining('optimized-road-line') })
  })

  it('keeps both actual driving legs when starting with the farthest stop', async () => {
    const mock = mockGoogle(
      Response.json([
        { condition: 'ROUTE_EXISTS', duration: '100s', distanceMeters: 500 },
        { destinationIndex: 1, condition: 'ROUTE_EXISTS', duration: '250s', distanceMeters: 1900 },
      ]),
      googleRoute('back-via-a', [leg(-33.41), leg(-33.4)]),
      googleRoute('outbound-to-b', [leg(-33.43)]),
    )

    const result = await optimizeDailyRoute({ ...input, mode: 'farthest' })
    expect(mock).toHaveBeenCalledTimes(3)
    expect(result).toMatchObject({ status: 'ready', stopIds: ['b', 'a'] })
    const paths = result.status === 'ready' ? new URL(result.mapUrl!).searchParams.getAll('path') : []
    expect(paths.map(item => item.split('|enc:')[1])).toEqual(['outbound-to-b', 'back-via-a'])
  })

  it('does not send a preview request when the Maps Static key is missing', async () => {
    const mock = mockGoogle()
    vi.stubEnv('GOOGLE_MAPS_STATIC_API_KEY', '')

    expect(getStaticMapConfig()).toBeNull()
    expect(await previewDailyRouteMap(input)).toBeNull()
    expect(mock).not.toHaveBeenCalled()
  })

  it('keeps a shared Routes key out of browser image URLs', () => {
    mockGoogle()
    vi.stubEnv('GOOGLE_MAPS_STATIC_API_KEY', 'routes-private-test-key')
    expect(getStaticMapConfig()).toBeNull()
  })
})
