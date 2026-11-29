import catalogo from './catalogo-tribunales.json'

// Source: docs/catalogo-tribunales-ojv.txt. For appellate searches, use the first-instance file options.
const catalog: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = catalogo

export const competenciasOJV = Object.keys(catalog)

export function cortesOJV(competencia: string) {
  return Object.hasOwn(catalog, competencia) ? Object.keys(catalog[competencia]) : []
}

export function tribunalesOJV(competencia: string, corte: string): readonly string[] {
  const cortes = Object.hasOwn(catalog, competencia) ? catalog[competencia] : undefined
  return cortes && Object.hasOwn(cortes, corte) ? cortes[corte] : []
}
