import 'server-only'

import { readCoordinates, type LookupMatch, type LookupResult, type NavigationPoint } from './addresses'

type RoutesResult = {
  geocodingResults?: { destination?: { placeId?: string; type?: string[]; partialMatch?: boolean; geocoderStatus?: { code?: number } } }
  routes?: { legs?: { endLocation?: { latLng?: unknown } }[] }[]
}

type GeocodingResult = {
  placeId?: string
  location?: unknown
  types?: string[]
  formattedAddress?: string
  granularity?: string
  addressComponents?: { longText?: string; shortText?: string; types?: string[] }[]
}

function navigationPoint(placeId: string | undefined, location: unknown): NavigationPoint | null {
  const coordinates = readCoordinates(location)
  if (placeId) return coordinates ? { placeId, coordinates } : { placeId }
  return coordinates ? { coordinates } : null
}

async function lookupWithRoutes(address: string, key: string): Promise<LookupResult> {
  try {
    const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'geocodingResults.destination,routes.legs.endLocation',
      },
      body: JSON.stringify({
        // Matching endpoints yields geocoding evidence without depending on a drivable route from Santiago.
        origin: { address },
        destination: { address },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_UNAWARE',
        languageCode: 'es-CL',
        regionCode: 'CL',
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(5500),
    })
    if (!response.ok) return { status: response.status === 404 ? 'not_found' : 'unavailable' }

    const data: RoutesResult = await response.json()
    const result = data.geocodingResults?.destination
    if (!result || result.geocoderStatus?.code) return { status: 'not_found' }
    const point = navigationPoint(result.placeId, data.routes?.[0]?.legs?.[0]?.endLocation?.latLng)
    return point
      ? { status: 'found', match: { point, types: result.type ?? [], partial: result.partialMatch === true } }
      : { status: 'not_found' }
  } catch {
    return { status: 'unavailable' }
  }
}

async function lookupWithGeocoding(address: string, key: string, routesMatch?: LookupMatch): Promise<LookupResult> {
  const fields = ['placeId', 'location', 'types', 'formattedAddress', 'granularity', 'addressComponents']
  const placeId = routesMatch?.point.placeId
  const encoded = encodeURIComponent(placeId ?? address)
  const path = placeId ? 'places/' + encoded : 'address/' + encoded
  try {
    const response = await fetch('https://geocode.googleapis.com/v4/geocode/' + path + '?languageCode=es-CL&regionCode=CL', {
      headers: {
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': fields.map(field => placeId ? field : 'results.' + field).join(','),
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(5500),
    })
    if (!response.ok) return { status: response.status === 404 ? 'not_found' : 'unavailable' }

    const result: GeocodingResult | undefined = placeId
      ? await response.json()
      : (await response.json()).results?.[0]
    if (!result) return { status: 'not_found' }

    const point = navigationPoint(result.placeId ?? placeId, result.location) ?? routesMatch?.point
    if (!point) return { status: 'not_found' }

    const component = (type: string) => result.addressComponents?.find(item => item.types?.includes(type))
    return {
      status: 'found',
      match: {
        point,
        types: result.types ?? routesMatch?.types ?? [],
        partial: routesMatch?.partial ?? false,
        formattedAddress: result.formattedAddress,
        street: component('route')?.longText,
        number: component('street_number')?.longText,
        comuna: component('administrative_area_level_3')?.longText ?? component('locality')?.longText,
        country: component('country')?.shortText,
        precision: result.granularity,
      },
    }
  } catch {
    return { status: 'unavailable' }
  }
}

export async function lookupNavigationPoint(address: string): Promise<LookupResult> {
  const routesKey = process.env.GOOGLE_ROUTES_API_KEY?.trim()
  const geocodingKey = process.env.GOOGLE_GEOCODING_API_KEY?.trim()
  const routes = routesKey ? await lookupWithRoutes(address, routesKey) : { status: 'unavailable' } as const
  if (!geocodingKey) return routes

  const details = await lookupWithGeocoding(address, geocodingKey, routes.status === 'found' ? routes.match : undefined)
  if (routes.status === 'found' && details.status !== 'found') return routes
  return details
}
