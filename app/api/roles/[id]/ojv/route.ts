import { NextRequest } from 'next/server'
import { z } from 'zod'

import { ApiError, apiFailure, apiSuccess, parseApiInput, withApiUser } from '@/lib/api/server'
import { civilCaseReference, ojvIdentifier } from '@/lib/ojv/case'
import {
  isOjvMockEnabled, listOjvCortes, listOjvTribunales, loadOjvCuaderno,
  lookupOjvCase, OjvConnectorError, streamOjvPdf,
} from '@/lib/ojv/connector'
import mockReference from '@/lib/ojv/mock-reference.json'
import { withOjvMockSession } from '@/lib/ojv/mock-session'
import { prisma } from '@/lib/prisma'

const querySchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('cortes') }),
  z.strictObject({ action: z.literal('tribunales'), corte: z.string().regex(/^\d{1,10}$/) }),
  z.strictObject({
    action: z.literal('buscar'),
    competencia: z.literal(mockReference.competencia),
    corte: z.literal(mockReference.codigoCorte),
    tribunal: z.literal(mockReference.codigoTribunal),
    libro: z.literal(mockReference.libro),
    rol: z.literal(mockReference.rol),
    anio: z.literal(mockReference.anio),
  }),
  z.strictObject({ action: z.literal('detalle'), id: ojvIdentifier }),
  z.strictObject({
    action: z.literal('pdf'), document: z.enum(['folio', 'demanda']), id: ojvIdentifier,
    cuaderno: ojvIdentifier.optional(), numero: z.coerce.number().int().positive().optional(),
  }),
])

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isOjvMockEnabled()) return new Response(null, { status: 404 })
  const { id } = await params
  return withApiUser(request, 'get.roles.ojv.lookup', async user => {
    const rol = await prisma.rolCausa.findFirst({
      where: { id, officeId: user.officeId, tribunal: { officeId: user.officeId } },
      select: { rol: true, tribunal: { select: { nombre: true } } },
    })
    if (!rol?.tribunal) return apiFailure(new ApiError('NOT_FOUND', 'ROL no encontrado en tu oficina.', 404))

    const query = parseApiInput(querySchema, Object.fromEntries(request.nextUrl.searchParams))
    const caseReference = civilCaseReference(rol.rol, rol.tribunal.nombre)
    if (!caseReference || caseReference.tribunal !== mockReference.tribunal ||
        caseReference.libro !== mockReference.libro || caseReference.rol !== mockReference.rol ||
        caseReference.anio !== mockReference.anio) {
      return apiFailure(new ApiError('NOT_FOUND', 'La consulta de prueba solo admite el ROL y tribunal de demostración.', 404))
    }

    const reference = { ...mockReference, ...caseReference }
    const signal = request.signal
    async function reopenCase(token: string, cuaderno?: string) {
      const found = await lookupOjvCase(reference, signal, token)
      const detail = await loadOjvCuaderno(found.id, signal, token)
      if (!cuaderno || cuaderno === detail.selectedCuaderno) return detail
      const selected = detail.cuadernos.find(item => item.id === cuaderno)
      if (!selected) throw new OjvConnectorError(404)
      return loadOjvCuaderno(selected.id, signal, token)
    }

    try {
      switch (query.action) {
        case 'cortes':
          return apiSuccess(await listOjvCortes(request.signal))
        case 'tribunales':
          return apiSuccess(await listOjvTribunales(query.corte, request.signal))
        case 'buscar':
          return apiSuccess(await withOjvMockSession(user, token => lookupOjvCase(reference, signal, token)))
        case 'detalle':
          return apiSuccess(await withOjvMockSession(user, token => loadOjvCuaderno(query.id, signal, token),
            token => reopenCase(token, query.id === 'causa-demo' ? undefined : query.id)))
        case 'pdf':
          return await withOjvMockSession(user, token => streamOjvPdf(query.document, query.id, signal, token), async token => {
            const detail = await reopenCase(token, query.document === 'folio' ? query.cuaderno : undefined)
            let documentId = detail.demanda
            if (query.document === 'folio') {
              const found = detail.folios.find(folio => folio.hasPdf &&
                (query.numero === undefined ? folio.id === query.id : folio.numero === query.numero))
              documentId = found?.id ?? null
            }
            if (!documentId) throw new OjvConnectorError(404)
            return streamOjvPdf(query.document, documentId, signal, token)
          })
      }
    } catch (error) {
      if (!(error instanceof OjvConnectorError)) throw error
      if (error.status === 401) {
        const message = 'No se pudo reconectar a OJV. Revisa tu conexión de prueba en Ajustes y busca la causa nuevamente.'
        if (query.action === 'pdf') {
          return new Response(message, {
            status: 401,
            headers: { 'Content-Type': 'text/plain; charset=UTF-8', 'Cache-Control': 'private, no-store' },
          })
        }
        return apiFailure(new ApiError('UNAUTHORIZED', message, 401))
      }
      if (error.status === 404) {
        const message = query.action === 'pdf' ? 'El PDF no está disponible.' : 'No se encontró la información de prueba.'
        return apiFailure(new ApiError('NOT_FOUND', message, 404))
      }
      if (error.status === 504) {
        return apiFailure(new ApiError('REQUEST_TIMEOUT', 'La consulta OJV de prueba tardó demasiado.', 504))
      }
      return apiFailure(new ApiError('SERVICE_UNAVAILABLE', 'La conexión OJV de prueba no está disponible.', 502))
    }
  })
}
