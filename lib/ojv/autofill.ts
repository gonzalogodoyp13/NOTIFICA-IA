import { z } from 'zod'
import { browserCompetencia } from './browser-protocol'

export const maxPdfPages = 80
export const maxPdfCharacters = 160_000

export const autofillInput = z.strictObject({
  competencia: browserCompetencia,
  pages: z.array(z.strictObject({
    page: z.number().int().min(1).max(maxPdfPages),
    text: z.string().trim().min(1).max(maxPdfCharacters),
  })).min(1).max(maxPdfPages),
}).refine(({ pages }) => pages.reduce((length, page) => length + page.text.length, 0) <= maxPdfCharacters)

const sourcePage = z.number().int().nullable()
const extractedText = z.string().nullable()
const party = z.object({ nombre: extractedText, rut: extractedText, pagina: sourcePage })

export const autofillOutput = z.object({
  cuantia: z.object({ pesos: z.number().int().nullable(), texto: extractedText, pagina: sourcePage }),
  demandantes: z.array(party),
  ejecutados: z.array(party.extend({ direccion: extractedText, comuna: extractedText })),
  otrasPartes: z.array(party.extend({ rol: extractedText })),
})

export type AutofillOutput = z.infer<typeof autofillOutput>
export type PdfPage = z.infer<typeof autofillInput>['pages'][number]

export function splitOjvCaratula(value: string) {
  const separator = value.indexOf('/')
  if (separator < 0) return null
  const left = value.slice(0, separator).trim()
  const right = value.slice(separator + 1).trim()
  return left && right ? { left, right } : null
}

export function normalizeOjvName(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[º°]/g, '').replace(/[^a-z0-9]/g, '')
}

export function ojvOptionId(options: readonly { id: string; nombre: string }[], name: string) {
  if (!name) return ''
  const matches = options.filter(option => normalizeOjvName(option.nombre) === normalizeOjvName(name))
  return matches.length === 1 ? matches[0].id : ''
}
