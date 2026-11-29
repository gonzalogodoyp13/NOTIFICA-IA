import { z } from 'zod'

import mockReference from './mock-reference.json'

export const mockCaseNumber = [mockReference.libro, mockReference.rol, mockReference.anio].join('-')

export function civilCaseReference(caseNumber: string, tribunal: string) {
  const match = /^([A-Z]+)-(\d+)-(\d{4})$/.exec(caseNumber.trim().toUpperCase())
  if (!match || !tribunal.trim()) return null
  const [, libro, rol, anio] = match
  return { competencia: 'Civil', tribunal: tribunal.trim(), libro, rol, anio }
}

export const ojvIdentifier = z.string().regex(/^[a-z0-9-]{1,40}$/)
export const ojvCourtSchema = z.object({ id: z.string().regex(/^\d+$/), nombre: z.string().min(1) })
export const ojvSearchSchema = z.object({
  id: ojvIdentifier,
  caratula: z.string(),
})
export const ojvCaseSchema = z.object({
  selectedCuaderno: ojvIdentifier,
  demanda: ojvIdentifier.nullable(),
  cuadernos: z.array(z.object({
    id: ojvIdentifier,
    nombre: z.string(),
  })),
  folios: z.array(z.object({
    id: ojvIdentifier,
    numero: z.number().int().positive(),
    tramite: z.string(),
    descripcionTramite: z.string().default(''),
    fechaTramite: z.string().default(''),
    hasPdf: z.boolean(),
  })),
}).refine(detail => detail.cuadernos.some(cuaderno => cuaderno.id === detail.selectedCuaderno))

export type OjvCourt = z.infer<typeof ojvCourtSchema>
export type OjvSearchResult = z.infer<typeof ojvSearchSchema>
export type OjvCase = z.infer<typeof ojvCaseSchema>
