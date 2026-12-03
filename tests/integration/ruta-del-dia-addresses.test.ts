import { describe, expect, it } from 'vitest'
import { assessAddress, groupConfirmedStops, mapsSearchUrl, parseCoordinates, prepareAddress, type LookupMatch } from '@/lib/ruta-del-dia/addresses'

const original = 'Av. Los Pinos #123, Depto. 4, Maipú'
const address = prepareAddress(original, 'Maipú')
const rooftop: LookupMatch = {
  point: { placeId: 'building', coordinates: { latitude: -33.5, longitude: -70.7 } },
  types: ['street_address'],
  partial: false,
  formattedAddress: 'Avenida Los Pinos 123, Maipú, Chile',
  street: 'Avenida Los Pinos',
  number: '123',
  comuna: 'Maipú',
  country: 'CL',
  precision: 'ROOFTOP',
}

describe('Ruta del día address review', () => {
  it('preserves unit and access instructions while removing formatting markers and repeated comuna', () => {
    expect(address).toMatchObject({ lookup: 'Avenida Los Pinos 123, Maipú, Chile', details: ['Depto. 4'] })
    expect(prepareAddress('Pje. Los Pinos N° 123 Torre B, timbre azul', 'Maipú')).toMatchObject({
      lookup: 'Pasaje Los Pinos 123, Maipú, Chile',
      details: ['Torre B', 'timbre azul'],
    })
    expect(prepareAddress('Avenida del Local 123', 'Maipú').street).toBe('Avenida del Local')
    expect(prepareAddress('Av. Los Pinos Depto. 4', 'Maipú')).toMatchObject({
      lookup: 'Avenida Los Pinos, Maipú, Chile', number: null, details: ['Depto. 4'],
    })
    expect(prepareAddress('Av. Los Pinos #123 Maipú', 'Maipú').lookup).toBe(address.lookup)
    expect(address.details[0]).toBe('Depto. 4')
  })

  it('flags typos, a changed street number and interpolated results', () => {
    expect(assessAddress(address, address.lookup, rooftop).issues).toEqual([])
    expect(assessAddress(address, address.lookup, { ...rooftop, partial: true }).issues.join()).toContain('coincidencia parcial')
    const edited = 'Avenida Los Pinos 125, Maipú, Chile'
    const comparison = assessAddress(address, edited, { ...rooftop, number: '125', precision: 'RANGE_INTERPOLATED' })
    expect(comparison.issues.join()).toMatch(/cambió.*número.*estimó/)
  })

  it('flags absent and nonexistent numbers instead of treating a street-level pin as a visit address', () => {
    const streetOnly = prepareAddress('Av. Los Pinos', 'Maipú')
    const result = assessAddress(streetOnly, streetOnly.lookup, {
      ...rooftop, types: ['route'], number: undefined, precision: 'GEOMETRIC_CENTER',
    })
    expect(result.specific).toBe(false)
    expect(result.issues.join()).toMatch(/no tiene un número.*zona general.*aproximada/)
    const nonexistent = prepareAddress('Av. Los Pinos 999999', 'Maipú')
    expect(assessAddress(nonexistent, nonexistent.lookup, {
      point: rooftop.point, types: ['route'], partial: true,
    }).issues.join()).toMatch(/coincidencia parcial.*zona general/)
  })

  it('catches the same street in the wrong comuna even when Routes does not flag a partial match', () => {
    const otherComuna = prepareAddress(original.replace('Maipú', 'Cerrillos'), 'Cerrillos')
    expect(otherComuna.lookup).not.toBe(address.lookup)
    expect(assessAddress(otherComuna, otherComuna.lookup, rooftop).issues.join()).toContain('comuna encontrada difiere')
    expect(assessAddress(otherComuna, otherComuna.lookup, { point: rooftop.point, types: ['street_address'], partial: false }).issues.join()).toContain('no devolvió el detalle')
  })

  it('groups confirmed visits in one building by place ID and keeps each original address', () => {
    const neighbor = 'Av. Los Pinos 123, Depto. 5, Maipú'
    expect(prepareAddress(neighbor, 'Maipú').lookup).toBe(address.lookup)
    const target = { kind: 'address' as const, source: 'google_maps' as const, label: rooftop.formattedAddress!, point: rooftop.point }
    const stops = groupConfirmedStops([
      { visit: original, target },
      { visit: neighbor, target },
      { visit: 'other', target: { ...target, point: { placeId: 'other-building' } } },
    ])
    expect(stops).toHaveLength(2)
    expect(stops[0].visits.map(entry => entry.visit)).toEqual([original, neighbor])
  })

  it('keeps an explicitly selected reference pin and opens the map at the confirmed target', () => {
    const coordinates = parseCoordinates('-33.5, -70.7')
    expect(coordinates).toEqual({ latitude: -33.5, longitude: -70.7 })
    expect(parseCoordinates('123, -70.7')).toBeNull()
    const map = new URL(mapsSearchUrl('Ignored for pinpointing', rooftop.point))
    expect(map.searchParams.get('query')).toBe('-33.5,-70.7')
    expect(map.searchParams.get('query_place_id')).toBe('building')
  })
})
