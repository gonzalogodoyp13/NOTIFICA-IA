import 'server-only'

import { readCoordinates } from './addresses'
import { getStaticMapConfig, staticRouteMapUrl, type RouteMapGeometry } from './routeMap'
import type { DriveEstimate, OptimizationResult, OptimizeRouteInput, RoutePoint, RouteStart } from './routePlan'

type Waypoint = { address: string } | { placeId: string } | { location: { latLng: { latitude: number; longitude: number } } }
type Stop = OptimizeRouteInput['stops'][number]
type RawEstimate = { distanceMeters?: number; duration?: string }
type GoogleRoute = RawEstimate & {
  optimizedIntermediateWaypointIndex?: number[]
  polyline?: { encodedPolyline?: string }
  legs?: { startLocation?: { latLng?: unknown }; endLocation?: { latLng?: unknown } }[]
}
type MatrixElement = RawEstimate & {
  originIndex?: number
  destinationIndex?: number
  condition?: string
  status?: { code?: number }
}
type ComputedPlan = Exclude<OptimizationResult, { status: 'ready' }> | (
  Omit<Extract<OptimizationResult, { status: 'ready' }>, 'mapUrl'> & { geometry?: RouteMapGeometry }
)
type ComputeOptions = { captureMap: boolean; reorder: boolean; finishIsStop?: boolean }

function pointWaypoint(point: RoutePoint): Waypoint {
  return 'placeId' in point ? { placeId: point.placeId } : { location: { latLng: point.coordinates } }
}

function startWaypoint(start: RouteStart): Waypoint {
  return start.kind === 'location' ? { location: { latLng: start.coordinates } } : { address: start.address }
}

function estimate(item: RawEstimate): DriveEstimate | null {
  if (typeof item.duration !== 'string' || !/^\d+(\.\d+)?s$/.test(item.duration)) return null
  const durationSeconds = Number(item.duration.slice(0, -1))
  const distanceMeters = item.distanceMeters ?? 0
  return Number.isFinite(durationSeconds) && Number.isInteger(distanceMeters) && distanceMeters >= 0
    ? { durationSeconds, distanceMeters } : null
}

async function googleRequest(path: string, body: unknown, mask: string, key: string) {
  return fetch('https://routes.googleapis.com/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': mask },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(8500),
  })
}

function readGeometry(route: GoogleRoute, stopCount: number): RouteMapGeometry | undefined {
  const line = route.polyline?.encodedPolyline
  if (!line) return undefined
  const start = readCoordinates(route.legs?.[0]?.startLocation?.latLng)
  return {
    polylines: [line],
    start: start ?? undefined,
    stops: Array.from({ length: stopCount }, (_, index) => readCoordinates(route.legs?.[index]?.endLocation?.latLng)),
  }
}

async function compute(origin: Waypoint, destination: Waypoint, stops: Stop[], key: string, options: ComputeOptions): Promise<ComputedPlan> {
  const optimize = options.reorder && stops.length > 1
  const mask = ['routes.duration', 'routes.distanceMeters']
  if (optimize) mask.push('routes.optimizedIntermediateWaypointIndex')
  if (options.captureMap) mask.push('routes.polyline.encodedPolyline', 'routes.legs.startLocation.latLng', 'routes.legs.endLocation.latLng')

  const response = await googleRequest('directions/v2:computeRoutes', {
    origin,
    destination,
    ...(stops.length > 0 ? { intermediates: stops.map(stop => pointWaypoint(stop.point)) } : {}),
    ...(optimize ? { optimizeWaypointOrder: true } : {}),
    ...(options.captureMap ? { polylineQuality: 'OVERVIEW', polylineEncoding: 'ENCODED_POLYLINE' } : {}),
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_UNAWARE',
    regionCode: 'CL',
    languageCode: 'es-CL',
  }, mask.join(','), key)

  if (!response.ok) return { status: response.status === 404 ? 'route_not_found' : 'unavailable' }
  const data: { routes?: GoogleRoute[] } = await response.json()
  const route = data.routes?.[0]
  if (!route) return { status: 'route_not_found' }
  const duration = estimate(route)
  if (!duration) return { status: 'unavailable' }

  const indexes = optimize ? route.optimizedIntermediateWaypointIndex : stops.map((_, index) => index)
  if (!indexes || indexes.length !== stops.length || new Set(indexes).size !== stops.length ||
    indexes.some(index => !Number.isInteger(index) || index < 0 || index >= stops.length)) return { status: 'unavailable' }
  const geometry = options.captureMap ? readGeometry(route, stops.length + (options.finishIsStop ? 1 : 0)) : undefined
  return { status: 'ready', stopIds: indexes.map(index => stops[index].id), estimate: duration, geometry }
}

async function farthest(input: OptimizeRouteInput, office: Waypoint, key: string, captureMap: boolean): Promise<ComputedPlan> {
  const response = await googleRequest('distanceMatrix/v2:computeRouteMatrix', {
    origins: [{ waypoint: office }],
    destinations: input.stops.map(stop => ({ waypoint: pointWaypoint(stop.point) })),
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_UNAWARE',
    regionCode: 'CL',
  }, 'originIndex,destinationIndex,status,condition,distanceMeters,duration', key)
  if (!response.ok) return { status: response.status === 404 ? 'route_not_found' : 'unavailable' }
  const data: MatrixElement[] = await response.json()
  if (!Array.isArray(data) || data.length !== input.stops.length) return { status: 'unavailable' }

  const unreachable: string[] = []
  const seen = new Set<number>()
  let first: { index: number; leg: DriveEstimate } | undefined
  for (const row of data) {
    const index = row.destinationIndex ?? 0
    const stop = input.stops[index]
    if ((row.originIndex ?? 0) !== 0 || !Number.isInteger(index) || !stop || seen.has(index)) return { status: 'unavailable' }
    seen.add(index)
    if (row.condition === 'ROUTE_NOT_FOUND' || row.status?.code === 5) {
      unreachable.push(stop.id)
      continue
    }
    if (row.status?.code || row.condition !== 'ROUTE_EXISTS') return { status: 'unavailable' }

    const leg = estimate(row)
    if (!leg) return { status: 'unavailable' }
    if (!first || leg.durationSeconds > first.leg.durationSeconds ||
      (leg.durationSeconds === first.leg.durationSeconds && index < first.index)) first = { index, leg }
  }
  if (unreachable.length) return { status: 'unreachable', stopIds: unreachable }
  if (!first) return { status: 'route_not_found' }

  const { index: firstIndex } = first
  const firstStop = input.stops[firstIndex]
  const firstWaypoint = pointWaypoint(firstStop.point)
  const rest = input.stops.filter((_, index) => index !== firstIndex)
  // The matrix gives durations, so the outbound leg needs its own polyline.
  const [back, outbound] = await Promise.all([
    compute(firstWaypoint, office, rest, key, { reorder: true, captureMap }),
    captureMap
      ? compute(office, firstWaypoint, [], key, { reorder: false, captureMap: true, finishIsStop: true }).catch(() => null)
      : null,
  ])
  if (back.status !== 'ready') return back
  const geometry = back.geometry && outbound?.status === 'ready' && outbound.geometry ? {
    polylines: [...outbound.geometry.polylines, ...back.geometry.polylines],
    start: outbound.geometry.start,
    stops: [...outbound.geometry.stops, ...back.geometry.stops],
  } : undefined

  return {
    status: 'ready',
    stopIds: [firstStop.id, ...back.stopIds],
    firstLeg: first.leg,
    estimate: {
      distanceMeters: first.leg.distanceMeters + back.estimate.distanceMeters,
      durationSeconds: first.leg.durationSeconds + back.estimate.durationSeconds,
    },
    geometry,
  }
}

async function fixedEndpoints(input: OptimizeRouteInput, origin: Waypoint, key: string, options: ComputeOptions): Promise<ComputedPlan> {
  const finish = input.finish
  if (finish.kind === 'manual') return compute(origin, { address: finish.address }, input.stops, key, options)
  if (finish.kind === 'start') return compute(origin, origin, input.stops, key, options)

  const last = input.stops.find(stop => stop.id === finish.stopId)
  if (!last) return { status: 'route_not_found' }
  const result = await compute(origin, pointWaypoint(last.point), input.stops.filter(stop => stop !== last), key, { ...options, finishIsStop: true })
  return result.status === 'ready' ? { ...result, stopIds: [...result.stopIds, last.id] } : result
}

export async function optimizeDailyRoute(input: OptimizeRouteInput): Promise<OptimizationResult> {
  const key = process.env.GOOGLE_ROUTES_API_KEY?.trim()
  if (!key) return { status: 'unavailable' }
  const config = getStaticMapConfig()
  const origin = startWaypoint(input.start)
  try {
    const result = input.mode === 'farthest'
      ? await farthest(input, origin, key, !!config)
      : await fixedEndpoints(input, origin, key, { reorder: true, captureMap: !!config })
    if (result.status !== 'ready') return result
    const { geometry, ...plan } = result
    return config ? { ...plan, mapUrl: geometry ? staticRouteMapUrl(geometry, config) : null } : plan
  } catch {
    return { status: 'unavailable' }
  }
}

export async function previewDailyRouteMap(input: OptimizeRouteInput): Promise<string | null> {
  const config = getStaticMapConfig()
  const key = process.env.GOOGLE_ROUTES_API_KEY?.trim()
  if (!key || !config) return null
  try {
    const result = await fixedEndpoints(input, startWaypoint(input.start), key, { reorder: false, captureMap: true })
    return result.status === 'ready' && result.geometry ? staticRouteMapUrl(result.geometry, config) : null
  } catch {
    return null
  }
}
