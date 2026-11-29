import { z } from 'zod'
import { ojvCompetencias, ojvProfile } from './competencia'
import targets from './browser-targets.json'

export const appOrigin = targets.development
export const productionAppOrigin = targets.production
export const ojvIntakePath = '/demandas/nueva'
// Chrome derives this ID from the public key in browser-extension/ojv/manifest.json.
export const ojvExtensionId = 'gdgaiglmihpbokmmniiamlchcldnjhel'
export const ojvOrigin = 'https://oficinajudicialvirtual.pjud.cl'
export const ojvHome = `${ojvOrigin}/home/`
export const browserBridge = 'notifica-ia:ojv-browser:v3'
export type OjvBrowserConfig = { origin: string; extensionId: string }

const code = z.string().regex(/^[1-9]\d{0,9}$/)
const handle = z.string().uuid()
export const browserCompetencia = z.enum(ojvCompetencias)

const browserSearch = z.strictObject({
  action: z.literal('search'), competencia: browserCompetencia, court: code.optional(), tribunal: code.optional(),
  book: z.string().regex(/^[A-Z0-9]{1,12}$/).optional(), rol: z.string().regex(/^\d{1,12}$/), year: z.string().regex(/^\d{4}$/),
})

export const browserAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('prepare') }),
  z.strictObject({ action: z.literal('status') }),
  z.strictObject({ action: z.literal('disconnect') }),
  z.strictObject({ action: z.literal('courts'), competencia: browserCompetencia }),
  z.strictObject({ action: z.literal('tribunals'), competencia: browserCompetencia, court: code }),
  z.strictObject({ action: z.literal('appealTypes'), court: code, year: z.string().regex(/^\d{4}$/) }),
  browserSearch,
  z.strictObject({ action: z.literal('detail'), handle }),
  z.strictObject({ action: z.literal('pdf'), handle }),
  z.strictObject({ action: z.literal('readPdf'), handle }),
]).refine(action => {
  if (action.action === 'tribunals') return ojvProfile(action.competencia).tribunal
  if (action.action !== 'search') return true
  const profile = ojvProfile(action.competencia)
  return Boolean(action.court) === profile.court && Boolean(action.tribunal) === profile.tribunal &&
    Boolean(action.book) === profile.book &&
    (action.competencia !== 'Corte Apelaciones' || code.safeParse(action.book).success)
})

export type OjvBrowserAction = z.infer<typeof browserAction>
