export const ojvCompetencias = ['Corte Suprema', 'Corte Apelaciones', 'Civil', 'Laboral', 'Penal', 'Cobranza', 'Familia'] as const
export type OjvCompetencia = typeof ojvCompetencias[number]

const profiles = {
  'Corte Suprema': { code: '1', suffix: 'Suprema', court: false, tribunal: false, book: false },
  'Corte Apelaciones': { code: '2', suffix: 'Apelaciones', court: true, tribunal: false, book: true },
  Civil: { code: '3', suffix: 'Civil', court: true, tribunal: true, book: true },
  Laboral: { code: '4', suffix: 'Laboral', court: true, tribunal: true, book: true },
  Penal: { code: '5', suffix: 'Penal', court: true, tribunal: true, book: true },
  Cobranza: { code: '6', suffix: 'Cobranza', court: true, tribunal: true, book: true },
  Familia: { code: '7', suffix: 'Familia', court: true, tribunal: true, book: true },
} as const satisfies Record<OjvCompetencia, unknown>

export function ojvProfile(competencia: OjvCompetencia) {
  const profile = profiles[competencia]
  const folder = `/relator/${profile.suffix.toLowerCase()}`
  return {
    ...profile,
    searchPath: `${folder}/consultaRit${profile.suffix}.php`,
    detailPath: `${folder}/modal/causa${profile.suffix}.php`,
    detailHandler: `detalleCausa${profile.suffix}`,
    documentsPath: `${folder}/documentos/`,
  }
}

export function parseOjvCaseNumber(caseNumber: string) {
  const match = /^(?:([\p{L}\d][\p{L}\d .-]{0,60}?)\s*-\s*)?(\d{1,12}|\d{1,3}(?:\.\d{3}){1,3})\s*-\s*(\d{4})$/u.exec(caseNumber.trim().toUpperCase())
  return match ? { book: match[1]?.trim() ?? '', rol: match[2].replace(/\./g, ''), year: match[3] } : null
}
