import { ojvProfile, type OjvCompetencia } from './competencia'

type SearchReference = { court?: string, tribunal?: string, book?: string, rol: string, year: string }

export function ojvSearchForm(competencia: OjvCompetencia, reference: SearchReference) {
  const profile = ojvProfile(competencia)
  return {
    competencia: profile.code,
    ...(reference.court && { conCorte: reference.court }),
    ...(reference.tribunal && { conTribunal: reference.tribunal }),
    ...(reference.book && { conTipoCausa: reference.book }),
    conRolCausa: reference.rol,
    conEraCausa: reference.year,
    conTipoBusApe: '0',
    ...(competencia === 'Corte Suprema' && { conTipoBus: '0' }),
    'radio-groupPenal': '1',
    'radio-group': '1',
    ruc1: '',
    ruc2: '',
    ruc3: '',
    ruc4: '',
    rucPen1: '',
    rucPen2: '',
    conCaratulado: '',
  }
}

export const civilSearchForm = (reference: Required<SearchReference>) => ojvSearchForm('Civil', reference)
