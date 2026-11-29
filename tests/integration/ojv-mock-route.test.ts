import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GET } from '@/app/api/roles/[id]/ojv/route'
import mockReference from '@/lib/ojv/mock-reference.json'
import { readCivilDetailHtml, readCivilSearchHtml } from '@/lib/ojv/civil-html'

const { findFirst, office, mockFetch, withSession } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  office: { id: 7 },
  mockFetch: vi.fn(),
  withSession: vi.fn(),
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/ojv/mock-session', () => ({ withOjvMockSession: withSession }))
vi.mock('@/lib/prisma', () => ({ prisma: { rolCausa: { findFirst } } }))
vi.mock('@/lib/security/rateLimit', () => ({ enforceRequestQuota: vi.fn() }))
vi.mock('@/lib/audit/activityEvent', () => ({ recordActivityEvent: vi.fn(), recordBestEffortEvent: vi.fn() }))
vi.mock('@/lib/diagnostics/server', () => ({ reportUnexpected: vi.fn() }))
vi.mock('@/lib/supabaseServer', () => ({ createServerSupabaseClient: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({
  AuthResolutionError: Error,
  resolveAuthenticatedUser: async () => ({ id: 'receptor', officeId: office.id }),
}))

function request(extra: Record<string, string> = {}) {
  const query = new URLSearchParams({ action: 'cortes', ...extra })
  return GET(new NextRequest(`http://localhost/api/roles/demo/ojv?${query}`), {
    params: Promise.resolve({ id: 'demo' }),
  })
}

function searchHtml(id: string) {
  return new Response(`<table><tr><th>ROL</th><th>Caratulado</th><th></th></tr>
    <tr><td>C-900001-2099</td><td>Ejemplo</td><td><i onClick="detalleCausaCivil('${id}', 'unused-token');"></i></td></tr></table>`)
}

function detailHtml(selected: string, document?: string) {
  return new Response(`<select id="selCuaderno">
    <option value="principal"${selected === 'principal' ? ' selected' : ''}>Principal</option>
    <option value="apremio"${selected === 'apremio' ? ' selected' : ''}>Apremio</option>
    </select><table><tr><th>Folio</th><th>Doc.</th><th>Trámite</th><th>Descripción del trámite</th><th>Fecha de trámite</th></tr>${
      document ? `<tr><td>1</td><td><form action="relator/civil/documentos/docuS.php" method="GET">
      <input type="hidden" name="dtaDoc" value="${document}"><button>Abrir</button></form></td>
      <td>Resolución</td><td>Ejemplo &amp; descripción</td><td>27/11/2026</td></tr>` : ''
    }</table>`)
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development')
  vi.stubEnv('OJV_MOCK_ENABLED', 'true')
  vi.stubGlobal('fetch', mockFetch)
  office.id = 7
  mockFetch.mockReset()
  withSession.mockReset().mockImplementation((_user, run) => run('fixture-token'))
  findFirst.mockImplementation(async ({ where }) => where.officeId === 7 && where.tribunal.officeId === 7
    ? { rol: 'C-900001-2099', tribunal: { nombre: mockReference.tribunal } }
    : null)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('OJV mock route', () => {
  it('blocks both lookup and PDF preview across offices before calling the connector', async () => {
    office.id = 8
    expect((await request()).status).toBe(404)
    expect((await request({ action: 'pdf', document: 'folio', id: 'principal-1' })).status).toBe(404)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('forces a local, development-only fixture', async () => {
    expect((await request({ action: 'buscar', corte: '901' })).status).toBe(400)
    findFirst.mockResolvedValueOnce({ rol: 'C-1-2026', tribunal: { nombre: mockReference.tribunal } })
    expect((await request()).status).toBe(404)
    vi.stubEnv('NODE_ENV', 'production')
    expect((await request()).status).toBe(404)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('loads the court lists using the observed form parameters', async () => {
    mockFetch.mockResolvedValueOnce(new Response('<option value="900"> Corte de Prueba </option>'))
    mockFetch.mockResolvedValueOnce(Response.json([{ COD_TRIBUNAL: '9001', GLS_TRIBUNAL: mockReference.tribunal }]))
    expect(await (await request()).json()).toMatchObject({ data: [{ id: '900', nombre: mockReference.corte }] })
    expect(await (await request({ action: 'tribunales', corte: '900' })).json()).toMatchObject({
      data: [{ id: '9001', nombre: mockReference.tribunal }],
    })
    expect(mockFetch.mock.calls.map(([url, init]) => [
      url.pathname, init.method, Object.fromEntries(init.body),
    ])).toEqual([
      ['/relator/cargaCombos/cargaComboCortes.php', 'POST', { codCompetencia: '3', cargo: '3' }],
      ['/combosJSON/leeTrib.php', 'POST', { codCompetencia: '3', codCorte: '900', tipoBusqueda: '1' }],
    ])
  })

  it('sends the complete search and uses the returned case ID and selected cuaderno as dtaCausa', async () => {
    mockFetch.mockResolvedValueOnce(searchHtml('causa-demo'))
    mockFetch.mockResolvedValueOnce(detailHtml('principal', 'principal-1'))
    mockFetch.mockResolvedValueOnce(detailHtml('apremio'))
    const search = await request({
      action: 'buscar', competencia: 'Civil', corte: '900', tribunal: '9001',
      libro: 'C', rol: '900001', anio: '2099',
    })
    const { data: result } = await search.json()
    const first = await request({ action: 'detalle', id: result.id })
    const { data: detail } = await first.json()
    expect(detail.folios[0]).toMatchObject({
      tramite: 'Resolución', descripcionTramite: 'Ejemplo & descripción', fechaTramite: '27/11/2026',
    })
    const second = await request({ action: 'detalle', id: detail.cuadernos[1].id })
    expect((await second.json()).data.selectedCuaderno).toBe('apremio')
    const [lookup, open, change] = mockFetch.mock.calls
    expect(lookup[0].pathname).toBe('/relator/civil/consultaRitCivil.php')
    expect(lookup[1].method).toBe('POST')
    expect(Object.fromEntries(lookup[1].body)).toMatchObject({
      competencia: '3', conCorte: '900', conTribunal: '9001',
      conTipoCausa: 'C', conRolCausa: '900001', conEraCausa: '2099',
    })
    for (const [call, id] of [[open, 'causa-demo'], [change, 'apremio']] as const) {
      expect(call[0].pathname).toBe('/relator/civil/modal/causaCivil.php')
      expect(call[1].method).toBe('POST')
      expect(Object.fromEntries(call[1].body)).toEqual({ dtaCausa: id })
    }
  })

  it('streams folio PDFs by cuaderno and uses a separate route for texto de demanda', async () => {
    mockFetch.mockImplementation(async (url: URL) => {
      expect(url.origin).toBe('http://127.0.0.1:4317')
      return new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } })
    })

    for (const [document, id, path, field] of [
      ['folio', 'principal-1', 'docuS.php', 'dtaDoc'],
      ['folio', 'apremio-1', 'docuS.php', 'dtaDoc'],
      ['demanda', 'demanda-demo', 'docu.php', 'valorEncTxtDmda'],
    ]) {
      const response = await request({ action: 'pdf', document, id })
      expect(response.status).toBe(200)
      expect(response.headers.get('Content-Type')).toBe('application/pdf')
      expect(response.headers.get('Content-Disposition')).toBe(`inline; filename="ojv-${id}.pdf"`)
      expect(response.headers.get('Cache-Control')).toBe('private, no-store')
      expect(await response.text()).toBe('%PDF-1.7')
      const [url, init] = mockFetch.mock.lastCall!
      expect(url.pathname).toBe(`/relator/civil/documentos/${path}`)
      expect(Object.fromEntries(url.searchParams)).toEqual({ [field]: id })
      expect(init.method).toBeUndefined()
    }
  })

  it('recognizes a successful HTTP response carrying the OJV access-denied page', async () => {
    mockFetch.mockImplementation(async () => new Response('<p>Acceso denegado</p>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=UTF-8' },
    }))

    const lookupQueries: Record<string, string>[] = [
      { action: 'buscar', competencia: 'Civil', corte: '900', tribunal: '9001', libro: 'C', rol: '900001', anio: '2099' },
      { action: 'detalle', id: 'causa-demo' },
    ]
    for (const query of lookupQueries) {
      const response = await request(query)
      expect(response.status).toBe(401)
      expect(await response.json()).toMatchObject({
        error: { code: 'UNAUTHORIZED', message: expect.stringContaining('busca la causa nuevamente') },
      })
    }

    for (const [document, id] of [['folio', 'principal-1'], ['demanda', 'demanda-demo']]) {
      const response = await request({ action: 'pdf', document, id })
      expect(response.status).toBe(401)
      expect(response.headers.get('Content-Type')).toContain('text/plain')
      expect(response.headers.get('Content-Disposition')).toBeNull()
      expect(await response.text()).toContain('Revisa tu conexión de prueba')
    }
  })

  it('distinguishes unavailable PDFs and unexpected HTML from session expiry', async () => {
    mockFetch.mockResolvedValueOnce(new Response(null, { status: 404 }))
    mockFetch.mockResolvedValueOnce(new Response('<p>Error inesperado</p>', {
      headers: { 'Content-Type': 'text/html' },
    }))
    expect((await request({ action: 'pdf', document: 'folio', id: 'principal-2' })).status).toBe(404)
    expect((await request({ action: 'pdf', document: 'folio', id: 'principal-1' })).status).toBe(502)
  })

  it('reopens the case and resolves a fresh folio handle before retrying the PDF', async () => {
    withSession.mockImplementationOnce(async (_user, run, recover) => {
      await expect(run('old-token')).rejects.toMatchObject({ status: 401 })
      return recover('new-token')
    })
    mockFetch
      .mockResolvedValueOnce(new Response('<p>Acceso denegado</p>', { headers: { 'Content-Type': 'text/html' } }))
      .mockResolvedValueOnce(searchHtml('fresh-case'))
      .mockResolvedValueOnce(detailHtml('principal'))
      .mockResolvedValueOnce(detailHtml('apremio', 'fresh-apremio-1'))
      .mockResolvedValueOnce(new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } }))
    const response = await request({ action: 'pdf', document: 'folio', id: 'old-apremio-1', cuaderno: 'apremio', numero: '1' })
    expect(await response.text()).toBe('%PDF-1.7')
    expect(mockFetch.mock.calls[0][1].headers.Authorization).toBe('Bearer old-token')
    expect(mockFetch.mock.calls.slice(1).map(([, init]) => init.headers.Authorization)).toEqual(Array(4).fill('Bearer new-token'))
    expect(mockFetch.mock.calls[2][1].body.get('dtaCausa')).toBe('fresh-case')
    expect(mockFetch.mock.lastCall?.[0].searchParams.get('dtaDoc')).toBe('fresh-apremio-1')
  })

  it('reports an upstream timeout as 504', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort())
    try {
      mockFetch.mockImplementationOnce(async (_url, { signal }) => signal.throwIfAborted())
      expect((await request()).status).toBe(504)
    } finally {
      timeout.mockRestore()
    }
  })
})

describe('OJV civil HTML', () => {
  it('extracts the first quoted argument from the requested case and decodes the caption', () => {
    const html = `<table><tr><td>Rol</td><td>Caratulado</td><td></td></tr>
      <tr><td>C-123-2026</td><td>Otra causa</td><td><i onclick="detalleCausaCivil('case.other.signature','ignored');"></i></td></tr>
      <tr><td>C - 456 - 2026</td><td>Garc&iacute;a &amp; Compa&ntilde;&iacute;a</td>
      <td><i onClick="detalleCausaCivil(&quot;case.payload.signature&quot;, &quot;unused.signature&quot;);"></i></td></tr></table>`
    expect(readCivilSearchHtml(html, 'C-456-2026')).toEqual({ id: 'case.payload.signature', caratula: 'García & Compañía' })
    expect(() => readCivilSearchHtml(html, 'C-789-2026')).toThrow('ROL solicitado')
  })

  it('extracts the selected cuaderno and specific PDF handles while ignoring foreign form actions', async () => {
    const html = `<form action="/relator/civil/documentos/docu.php"><input type="hidden" name="valorEncTxtDmda" value="demand.payload.signature"></form>${
      await detailHtml('apremio', 'folio.payload.signature').text()
    }`.replace('</table>', `<tr><td>2</td><td><form action="https://other.invalid/relator/civil/documentos/docuS.php">
      <input name="dtaDoc" value="foreign.payload.signature"></form></td><td>Otro trámite</td></tr></table>`)
    expect(readCivilDetailHtml(html)).toMatchObject({
      selectedCuaderno: 'apremio', demanda: 'demand.payload.signature',
      folios: [
        { numero: 1, documentId: 'folio.payload.signature', descripcionTramite: 'Ejemplo & descripción', fechaTramite: '27/11/2026' },
        { numero: 2, documentId: null, descripcionTramite: '', fechaTramite: '' },
      ],
    })
  })
})
