import 'server-only'

import { z } from 'zod'

import { ojvCaseSchema, ojvCourtSchema, ojvSearchSchema } from './case'
import { readCivilDetailHtml, readCivilSearchHtml } from './civil-html'
import { civilSearchForm } from './civil-search'
import mockReference from './mock-reference.json'

const mockOrigin = 'http://127.0.0.1:4317'
const timeoutMs = 5_000
const competencia = '3'

export function isOjvMockEnabled() {
  return process.env.NODE_ENV === 'development' && process.env.OJV_MOCK_ENABLED === 'true'
}

export class OjvConnectorError extends Error {
  constructor(public readonly status: number) {
    super('No se pudo completar la consulta OJV de prueba')
  }
}

async function readOjvText(response: Response) {
  const text = await response.text()
  if (/^\s*<p>\s*Acceso denegado\s*<\/p>\s*$/i.test(text)) {
    throw new OjvConnectorError(401)
  }
  return text
}

async function requestMock<T>(
  path: string,
  signal: AbortSignal | undefined,
  read: (response: Response) => T | Promise<T>,
  form?: Record<string, string>,
  session?: { token: string, method?: 'DELETE' },
) {
  const timeout = AbortSignal.timeout(timeoutMs)
  try {
    const response = await fetch(new URL(path, mockOrigin), {
      cache: 'no-store',
      redirect: 'error',
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      ...(form && { method: 'POST', body: new URLSearchParams(form) }),
      ...(session && { headers: { Authorization: `Bearer ${session.token}` } }),
      ...(session?.method && { method: session.method }),
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new OjvConnectorError([401, 404].includes(response.status) ? response.status : 502)
    }
    return await read(response)
  } catch (error) {
    if (error instanceof OjvConnectorError) throw error
    throw new OjvConnectorError(timeout.aborted ? 504 : 502)
  }
}

export function signInToMockOjv(credentials: { rut: string, password: string }) {
  return requestMock('/mock/session', undefined, async response => {
    return z.object({ token: z.string().uuid() }).parse(await response.json()).token
  }, credentials)
}

export function checkMockOjvSession(token: string) {
  return requestMock('/mock/session', undefined, () => undefined, undefined, { token })
}

export function expireMockOjvSession(token: string) {
  return requestMock('/mock/session', undefined, () => undefined, undefined, { token, method: 'DELETE' })
}

export function listOjvCortes(signal: AbortSignal) {
  return requestMock('/relator/cargaCombos/cargaComboCortes.php', signal, async response => {
    // This parser covers the synthetic option markup served by ojv-mock.mjs.
    const html = await readOjvText(response)
    const options = Array.from(html.matchAll(/<option value="(\d+)">([^<]+)<\/option>/g), ([, id, label]) => ({
      id,
      nombre: label.trim(),
    }))
    return ojvCourtSchema.array().min(1).parse(options)
  }, { codCompetencia: competencia, cargo: '3' })
}

const tribunalSchema = z.object({ COD_TRIBUNAL: z.string(), GLS_TRIBUNAL: z.string() })

export function listOjvTribunales(corte: string, signal: AbortSignal) {
  return requestMock('/combosJSON/leeTrib.php', signal, async response => {
    const tribunales = tribunalSchema.array().parse(JSON.parse(await readOjvText(response)))
    return ojvCourtSchema.array().parse(tribunales.map(tribunal => ({
      id: tribunal.COD_TRIBUNAL,
      nombre: tribunal.GLS_TRIBUNAL,
    })))
  }, { codCompetencia: competencia, codCorte: corte, tipoBusqueda: '1' })
}

export function lookupOjvCase(reference: typeof mockReference, signal: AbortSignal, token: string) {
  return requestMock('/relator/civil/consultaRitCivil.php', signal, async response => {
    const result = readCivilSearchHtml(await readOjvText(response), [reference.libro, reference.rol, reference.anio].join('-'))
    if (!result) throw new OjvConnectorError(404)
    return ojvSearchSchema.parse(result)
  }, civilSearchForm({
    court: reference.codigoCorte, tribunal: reference.codigoTribunal,
    book: reference.libro, rol: reference.rol, year: reference.anio,
  }), { token })
}

export function loadOjvCuaderno(selection: string, signal: AbortSignal, token: string) {
  return requestMock('/relator/civil/modal/causaCivil.php', signal, async response => {
    const detail = readCivilDetailHtml(await readOjvText(response), selection)
    return ojvCaseSchema.parse({
      ...detail,
      folios: detail.folios.map(({ documentId, ...folio }, index) => ({
        ...folio,
        id: documentId ?? `sin-pdf-${index}`,
        hasPdf: documentId !== null,
      })),
    })
  }, { dtaCausa: selection }, { token })
}

export function streamOjvPdf(document: 'folio' | 'demanda', id: string, signal: AbortSignal, token: string) {
  const path = document === 'folio' ? 'docuS.php' : 'docu.php'
  const field = document === 'folio' ? 'dtaDoc' : 'valorEncTxtDmda'
  return requestMock(`/relator/civil/documentos/${path}?${new URLSearchParams({ [field]: id })}`, signal, async response => {
    const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (!response.body || contentType !== 'application/pdf') {
      if (contentType === 'text/html') await readOjvText(response)
      else await response.body?.cancel().catch(() => undefined)
      throw new OjvConnectorError(502)
    }
    return new Response(response.body, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="ojv-${id}.pdf"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }, undefined, { token })
}
