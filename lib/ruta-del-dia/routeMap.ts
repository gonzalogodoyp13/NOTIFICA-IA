import 'server-only'

import { createHmac } from 'node:crypto'
import type { Coordinates } from './addresses'

export type RouteMapGeometry = {
  polylines: string[]
  start?: Coordinates
  stops: (Coordinates | null)[]
}

export function getStaticMapConfig() {
  const key = process.env.GOOGLE_MAPS_STATIC_API_KEY?.trim()
  if (!key || key === process.env.GOOGLE_ROUTES_API_KEY?.trim() || key === process.env.GOOGLE_GEOCODING_API_KEY?.trim()) return null
  return { key, secret: process.env.GOOGLE_MAPS_STATIC_SIGNING_SECRET?.trim() }
}

const greyStyles = [
  'feature:all|element:all|saturation:-100',
  'feature:poi|visibility:off',
  'feature:transit|visibility:off',
  'feature:road|element:geometry|lightness:12',
  'feature:water|element:geometry|color:0xd1d5db',
]

function pointText(point: Coordinates) {
  return point.latitude.toFixed(6) + ',' + point.longitude.toFixed(6)
}

export function staticRouteMapUrl(geometry: RouteMapGeometry, config: NonNullable<ReturnType<typeof getStaticMapConfig>>) {
  if (!geometry.polylines.length) return null
  const url = new URL('https://maps.googleapis.com/maps/api/staticmap')
  const params = url.searchParams
  params.set('size', '600x320')
  params.set('scale', '2')
  params.set('maptype', 'roadmap')
  params.set('language', 'es')
  params.set('region', 'CL')
  params.set('key', config.key)

  for (const style of greyStyles) params.append('style', style)
  for (const line of geometry.polylines) params.append('path', 'weight:5|color:0x2563eb|enc:' + line)
  if (geometry.start) params.append('markers', 'size:small|color:0x162b50|' + pointText(geometry.start))
  for (const [index, point] of geometry.stops.entries()) {
    if (!point) continue
    const style = index < 9 ? 'size:mid|color:0x2563eb|label:' + (index + 1) : 'size:small|color:0x2563eb'
    params.append('markers', style + '|' + pointText(point))
  }

  if (config.secret) {
    const signature = createHmac('sha1', Buffer.from(config.secret, 'base64url'))
      .update(url.pathname + url.search)
      .digest('base64url')
    params.set('signature', signature + '='.repeat((4 - signature.length % 4) % 4))
  }
  return url.href.length <= 16384 ? url.href : null
}
