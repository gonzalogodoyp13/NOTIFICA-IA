import { afterEach, describe, expect, it, vi } from 'vitest'
import { lookupNavigationPoint } from '@/lib/ruta-del-dia/googleAddressLookup'

vi.mock('server-only', () => ({}))

const address = 'Avenida Providencia 1550, Maipú, Chile'
const routes = {
  geocodingResults: { destination: { placeId: 'place-1', type: ['street_address'], partialMatch: true } },
  routes: [{ legs: [{ endLocation: { latLng: { latitude: -33.4, longitude: -70.6 } } }] }],
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Ruta del día Google lookup', () => {
  it('returns Routes evidence with the credential only in request headers', async () => {
    vi.stubEnv('GOOGLE_ROUTES_API_KEY', 'server-only-test')
    vi.stubEnv('GOOGLE_GEOCODING_API_KEY', '')
    const fetcher = vi.fn().mockResolvedValue(Response.json(routes))
    vi.stubGlobal('fetch', fetcher)

    const lookup = await lookupNavigationPoint(address)

    expect(lookup).toMatchObject({ status: 'found', match: { partial: true, point: { placeId: 'place-1' } } })
    expect(JSON.stringify(lookup)).not.toContain('server-only-test')
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [url, request] = fetcher.mock.calls[0]
    expect(url).toBe('https://routes.googleapis.com/directions/v2:computeRoutes')
    expect(request.headers['X-Goog-Api-Key']).toBe('server-only-test')
    expect(request.body).not.toContain('server-only-test')
    expect(JSON.parse(request.body).destination).toEqual({ address })
  })

  it('enriches the same Routes place with Geocoding v4 components and precision', async () => {
    vi.stubEnv('GOOGLE_ROUTES_API_KEY', 'routes-test')
    vi.stubEnv('GOOGLE_GEOCODING_API_KEY', 'geocoding-test')
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json(routes))
      .mockResolvedValueOnce(Response.json({
        placeId: 'place-1',
        location: { latitude: -33.4, longitude: -70.6 },
        formattedAddress: 'Avenida Providencia 1550, Providencia, Chile',
        granularity: 'RANGE_INTERPOLATED',
        addressComponents: [
          { longText: 'Avenida Providencia', types: ['route'] },
          { longText: '1550', types: ['street_number'] },
          { longText: 'Providencia', types: ['administrative_area_level_3'] },
          { shortText: 'CL', types: ['country'] },
        ],
      }))
    vi.stubGlobal('fetch', fetcher)

    expect(await lookupNavigationPoint(address)).toMatchObject({
      status: 'found',
      match: { street: 'Avenida Providencia', number: '1550', comuna: 'Providencia', country: 'CL', precision: 'RANGE_INTERPOLATED', partial: true },
    })
    expect(fetcher.mock.calls[1][0]).toContain('/v4/geocode/places/place-1?')
    expect(fetcher.mock.calls[1][1].headers['X-Goog-Api-Key']).toBe('geocoding-test')
  })

  it('retains provisional Routes evidence if optional Geocoding is unavailable', async () => {
    vi.stubEnv('GOOGLE_ROUTES_API_KEY', 'routes-test')
    vi.stubEnv('GOOGLE_GEOCODING_API_KEY', 'geocoding-test')
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json(routes))
      .mockResolvedValueOnce(new Response(null, { status: 403 })))

    const result = await lookupNavigationPoint(address)
    expect(result).toMatchObject({ status: 'found', match: { partial: true } })
    if (result.status === 'found') expect(result.match.formattedAddress).toBeUndefined()
  })

  it('keeps an upstream timeout and a no-match result distinct', async () => {
    vi.stubEnv('GOOGLE_ROUTES_API_KEY', 'routes-test')
    vi.stubEnv('GOOGLE_GEOCODING_API_KEY', '')
    vi.stubGlobal('fetch', vi.fn()
      .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
      .mockResolvedValueOnce(new Response(null, { status: 404 })))

    expect(await lookupNavigationPoint(address)).toEqual({ status: 'unavailable' })
    expect(await lookupNavigationPoint(address)).toEqual({ status: 'not_found' })
  })
})
