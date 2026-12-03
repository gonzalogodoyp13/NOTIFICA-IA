export type Coordinates = { latitude: number; longitude: number }

export type NavigationPoint =
  | { placeId: string; coordinates?: Coordinates }
  | { placeId?: never; coordinates: Coordinates }

export type NavigationTarget = {
  kind: 'address' | 'reference'
  label: string
  lookupLabel?: string
  source: 'google_maps' | 'manual_pin'
  point: NavigationPoint
}

export type LookupMatch = {
  point: NavigationPoint
  types: string[]
  partial: boolean
  formattedAddress?: string
  street?: string
  number?: string
  comuna?: string
  country?: string
  precision?: string
}

export type LookupResult =
  | { status: 'found'; match: LookupMatch }
  | { status: 'not_found' | 'unavailable' }

const unitOrAccess = /(?:^|[\s,;])(?:depto\.?|departamento|dpto\.?|apartamento|oficina|of\.|piso|torre|bloque|interior|entrada|acceso|timbre|port[oó]n|conserjer[ií]a|unidad|local|casa\s+interior)(?=[\s:.)-]|$)/i

const namedUnit = /^(?:depto\.?|dpto\.?|apartamento|departamento|torre|piso)\s*[:.]?\s*(?:\d|[a-z]\b)/i

export function normalizeStreet(value: string) {
  return value.trim()
    .replace(/^av(?:da)?\.?\s+/i, 'Avenida ')
    .replace(/^pje\.?\s+/i, 'Pasaje ')
    .replace(/^psje\.?\s+/i, 'Pasaje ')
    .replace(/\s*(?:#|(?:\bn(?:ro\.|[°º.]|[úu]m\.?)))\s*(?=\d)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function comparable(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[.,]/g, '').replace(/\s+/g, ' ').trim()
}

function splitNumber(line: string) {
  const match = /^(.*\S)\s+(\d+[a-z]?(?:[-/]\d+[a-z]?)?)$/i.exec(line)
  const streetTypeOnly = match && /^(?:calle|avenida|pasaje|camino|ruta)$/i.test(match[1])
  return match && !streetTypeOnly ? { street: match[1], number: match[2] } : { street: line, number: null }
}

export function prepareAddress(original: string | null, registeredComuna: string | null) {
  const comuna = registeredComuna?.trim() || null
  const parts = (original ?? '').split(/[,;\r\n]+/).map(part => part.trim()).filter(Boolean)
  const addressParts: string[] = []
  const details: string[] = []
  let inDetails = false
  for (const part of parts) {
    const normalized = comparable(part.replace(/^comuna\s+de\s+/i, ''))
    if (normalized === 'chile' || (comuna && normalized === comparable(comuna))) continue
    if (inDetails) {
      details.push(part)
      continue
    }
    const match = unitOrAccess.exec(part)
    const beforeMarker = match ? part.slice(0, match.index).trim() : ''
    const marker = match && (
      namedUnit.test(part.slice(match.index).trim()) ||
      (beforeMarker ? !!splitNumber(normalizeStreet(beforeMarker)).number : addressParts.length > 0)
    ) ? match : null
    const line = marker ? beforeMarker : part
    if (line && addressParts.length === 1 && /^(?:#|n[°º.]|nro\.)\s*\d+[a-z]?$/i.test(line)) {
      addressParts[0] += ' ' + line
    } else if (line) {
      addressParts.push(line)
    }
    if (marker) {
      details.push(part.slice(marker.index).trim())
      inDetails = true
    }
  }
  const words = (addressParts[0] ?? '').split(/\s+/)
  if (comuna) {
    const suffixWords = comuna.split(/\s+/).length
    if (words.length > suffixWords && comparable(words.slice(-suffixWords).join(' ')) === comparable(comuna)) {
      const beforeComuna = words.slice(0, -suffixWords).join(' ')
      if (splitNumber(normalizeStreet(beforeComuna)).number) words.splice(-suffixWords)
    }
  }
  const mainLine = normalizeStreet(words.join(' '))
  const { street, number } = splitNumber(mainLine)
  const lookup = mainLine ? [mainLine, ...addressParts.slice(1), comuna, 'Chile'].filter(Boolean).join(', ') : ''
  return { lookup, street, number, comuna, details }
}

export function assessAddress(expected: ReturnType<typeof prepareAddress>, lookup: string, match: LookupMatch) {
  const issues: string[] = []
  if (!expected.street) issues.push('La demanda no tiene calle registrada.')
  if (!expected.number) issues.push('La demanda no tiene un número verificable.')
  if (!expected.comuna) issues.push('La demanda no tiene comuna registrada.')
  if (comparable(lookup) !== comparable(expected.lookup)) issues.push('La búsqueda cambió respecto de la dirección preparada.')
  if (match.partial) issues.push('Google encontró una coincidencia parcial.')

  const specific = match.types.some(type => ['street_address', 'premise', 'subpremise'].includes(type))
  if (!specific && !match.number) issues.push('El resultado identifica una calle o zona general.')
  if (!match.formattedAddress) issues.push('Google Routes no devolvió el detalle de calle, número, comuna ni precisión.')
  else {
    if (!match.street || comparable(normalizeStreet(match.street)) !== comparable(expected.street)) {
      issues.push(match.street ? 'La calle encontrada difiere de la registrada.' : 'Google no identificó la calle.')
    }
    if (!match.number || comparable(match.number) !== comparable(expected.number ?? '')) {
      issues.push(match.number ? 'El número encontrado difiere del registrado.' : 'Google no identificó el número.')
    }
    if (!match.comuna || comparable(match.comuna) !== comparable(expected.comuna ?? '')) {
      issues.push(match.comuna ? 'La comuna encontrada difiere de la registrada.' : 'Google no identificó la comuna.')
    }
    if (match.country !== 'CL') issues.push('Google no confirmó que el resultado esté en Chile.')
    if (match.precision !== 'ROOFTOP') {
      issues.push(match.precision === 'RANGE_INTERPOLATED' ? 'Google estimó el punto entre números de la calle.' : 'La ubicación es aproximada o su precisión es desconocida.')
    }
  }
  return { issues, specific: specific || (!!match.street && !!match.number) }
}

export function readCoordinates(value: unknown): Coordinates | null {
  if (!value || typeof value !== 'object') return null
  const { latitude, longitude } = value as Partial<Coordinates>
  if (typeof latitude !== 'number' || typeof longitude !== 'number' ||
    !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) || Math.abs(longitude) > 180) return null
  return { latitude, longitude }
}

export function parseCoordinates(value: string) {
  const pair = /^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)$/.exec(value.trim())
  return pair ? readCoordinates({ latitude: Number(pair[1]), longitude: Number(pair[2]) }) : null
}

export function mapsSearchUrl(query: string, point?: NavigationPoint) {
  const coordinates = point?.coordinates
  const params = new URLSearchParams({
    api: '1',
    query: coordinates ? [coordinates.latitude, coordinates.longitude].join(',') : query,
  })
  if (point?.placeId) params.set('query_place_id', point.placeId)
  return 'https://www.google.com/maps/search/?' + params
}

export function groupConfirmedStops<T>(entries: { visit: T; target: NavigationTarget }[]) {
  const stops = new Map<string, { id: string; target: NavigationTarget; visits: typeof entries }>()
  for (const entry of entries) {
    const point = entry.target.point
    const id = point.placeId ? 'place:' + point.placeId : 'point:' + JSON.stringify(point.coordinates)
    const existing = stops.get(id)
    if (existing) existing.visits.push(entry)
    else stops.set(id, { id, target: entry.target, visits: [entry] })
  }
  return [...stops.values()]
}
