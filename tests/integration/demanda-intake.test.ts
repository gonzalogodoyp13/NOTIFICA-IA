import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { POST } from '@/app/api/demandas/route'
import { POST as extract } from '@/app/api/demandas/autofill/route'
import { splitOjvCaratula } from '@/lib/ojv/autofill'
import { productionAppOrigin } from '@/lib/ojv/browser-protocol'
import { cortesOJV, tribunalesOJV } from '@/lib/ojv/catalogo-tribunales'

const { prisma, generateText } = vi.hoisted(() => ({
  prisma: {
    $transaction: vi.fn(),
    demanda: { findFirst: vi.fn(), create: vi.fn() },
    rolCausa: { create: vi.fn() },
    tribunal: { upsert: vi.fn() },
  },
  generateText: vi.fn(),
}))

vi.mock('ai', () => ({ generateText, gateway: (model: string) => model, Output: { object: vi.fn() } }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/prisma', () => ({ prisma }))
vi.mock('@/lib/auth-server', () => ({
  AuthResolutionError: Error,
  resolveAuthenticatedUser: async () => ({ id: 'receptor', officeId: 7 }),
}))
vi.mock('@/lib/security/rateLimit', () => ({ enforceRequestQuota: vi.fn() }))
vi.mock('@/lib/audit/activityEvent', () => ({
  recordActivityEvent: vi.fn(),
  recordBestEffortEvent: vi.fn(),
  recordCriticalEvent: vi.fn(),
}))
vi.mock('@/lib/diagnostics/server', () => ({ reportUnexpected: vi.fn() }))
vi.mock('@/lib/supabaseServer', () => ({ createServerSupabaseClient: vi.fn() }))

const required = {
  rol: 'c-123-2026',
  caratula: 'Ejemplo/Pérez',
  ejecutados: [{ nombre: 'Persona de Prueba', rut: '11111111-1' }],
}

function submit(extra: Record<string, unknown> = {}) {
  return POST(new NextRequest('http://localhost/api/demandas', {
    method: 'POST',
    headers: { Origin: 'http://localhost', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...required, ...extra }),
  }))
}

beforeEach(() => {
  vi.clearAllMocks()
  prisma.demanda.findFirst.mockResolvedValue(null)
  prisma.$transaction.mockImplementation(run => run(prisma))
  prisma.demanda.create.mockImplementation(async ({ data }) => ({ id: 'demanda', ...data }))
  prisma.rolCausa.create.mockImplementation(async ({ data }) => ({ ...data, tribunal: null }))
})

afterEach(() => vi.unstubAllEnvs())

describe('Ingreso de demandas', () => {
  it('keeps the exact OJV court subsets separate within Laboral and across competitions', () => {
    const santiago = tribunalesOJV('Laboral', 'C.A. de Santiago')
    const sanMiguel = tribunalesOJV('Laboral', 'C.A. de San Miguel')
    expect(cortesOJV('Laboral')).toHaveLength(17)
    expect(santiago).toEqual([
      'Juzgado de Letras de Colina',
      '1º Juzgado de Letras del Trabajo de Santiago',
      '2º Juzgado de Letras del Trabajo de Santiago',
    ])
    expect(sanMiguel).toHaveLength(9)
    expect(sanMiguel).toContain('Juzgado de Letras del Trabajo de San Miguel')
    expect(tribunalesOJV('Cobranza', 'C.A. de Santiago')).not.toEqual(santiago)
  })

  it('creates a demand with just the marked fields', async () => {
    expect((await submit()).status).toBe(201)
    expect(prisma.demanda.create.mock.calls[0][0].data).toMatchObject({
      rol: 'C-123-2026', bancoId: null, abogadoId: null,
    })
    expect(prisma.rolCausa.create.mock.calls[0][0].data).toMatchObject({
      competencia: null, corte: null, tribunalId: null,
    })
    expect(prisma.tribunal.upsert).not.toHaveBeenCalled()
  })

  it('validates the selected tribunal against its court before writing', async () => {
    const competencia = 'Laboral'
    const corte = 'C.A. de San Miguel'
    const tribunal = 'Juzgado de Letras del Trabajo de San Miguel'
    expect((await submit({ competencia, corte: 'C.A. de Santiago', tribunal })).status).toBe(400)
    expect(prisma.$transaction).not.toHaveBeenCalled()

    expect((await submit({ competencia, corte, tribunal })).status).toBe(201)
    const [upsert] = prisma.tribunal.upsert.mock.calls[0]
    expect(upsert.create).toMatchObject({ officeId: 7, nombre: tribunal })
    expect(prisma.rolCausa.create.mock.calls[0][0].data).toMatchObject({
      competencia, corte, tribunalId: upsert.where.id,
    })
  })

  it('accepts a partial judicial selection and requires name and RUT', async () => {
    expect((await submit({ competencia: 'Laboral', corte: 'C.A. de San Miguel' })).status).toBe(201)
    expect(prisma.rolCausa.create.mock.calls[0][0].data).toMatchObject({
      competencia: 'Laboral', corte: 'C.A. de San Miguel', tribunalId: null,
    })
    expect((await submit({ ejecutados: [{ nombre: 'Persona de Prueba', rut: ' ' }] })).status).toBe(400)
    expect((await submit({ ejecutados: [] })).status).toBe(400)
  })
})

describe('Vista previa de autofill OJV', () => {
  const pages = [{ page: 3, text: 'Texto de demanda sintético' }]

  function preview(body: unknown, origin = 'http://localhost:3000') {
    return extract(new NextRequest(origin + '/api/demandas/autofill', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }))
  }

  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('APP_ORIGIN', 'http://localhost:3000')
    vi.stubEnv('OJV_BROWSER_ENABLED', 'true')
    vi.stubEnv('OJV_AUTOFILL_MODEL', 'fixture/model')
    vi.stubEnv('AI_GATEWAY_API_KEY', 'fixture-key')
  })

  it('splits the result-row title once, keeping slashes in the detail', () => {
    expect(splitOjvCaratula(' Ejemplo / Pérez y Cía. / Otros ')).toEqual({ left: 'Ejemplo', right: 'Pérez y Cía. / Otros' })
    expect(splitOjvCaratula('Ejemplo /')).toBeNull()
  })

  it('returns suggestions with the original pages and two distinct addresses without creating a demanda', async () => {
    generateText.mockResolvedValueOnce({ output: {
      cuantia: { pesos: 25_000, texto: '$25.000', pagina: 3 },
      demandantes: [{ nombre: 'Entidad de prueba', rut: null, pagina: 3 }],
      ejecutados: ['Calle Uno 10', 'Calle Dos 20'].map(direccion => ({
        nombre: 'Persona de prueba', rut: '11111111-1', direccion, comuna: 'Santiago', pagina: 3,
      })),
      otrasPartes: [],
    } })
    const response = await preview({ competencia: 'Cobranza', pages })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect((await response.json()).data).toMatchObject({
      cuantia: { pesos: 25_000, pagina: 3 },
      ejecutados: [{ direccion: 'Calle Uno 10' }, { direccion: 'Calle Dos 20' }],
    })
    expect(generateText).toHaveBeenCalledWith(expect.objectContaining({
      prompt: JSON.stringify({ competencia: 'Cobranza', pages }),
      providerOptions: { gateway: { zeroDataRetention: true } },
    }))
    expect(prisma.demanda.create).not.toHaveBeenCalled()
  })

  it('rejects requests with no PDF text or no configured provider', async () => {
    expect((await preview({ competencia: 'Familia', pages: [] })).status).toBe(400)
    vi.stubEnv('AI_GATEWAY_API_KEY', '')
    expect((await preview({ competencia: 'Familia', pages })).status).toBe(422)
    expect(generateText).not.toHaveBeenCalled()
  })

  it('opens the production route only for the enabled canonical origin with the release extension ID', async () => {
    const input = { competencia: 'Civil', pages }
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('APP_ORIGIN', productionAppOrigin)
    vi.stubEnv('OJV_EXTENSION_ID', 'a'.repeat(32))
    expect((await preview(input, productionAppOrigin)).status).toBe(404)

    vi.stubEnv('VERCEL_ENV', 'production')
    expect((await preview(input, 'https://notificaia.cl')).status).toBe(404)
    vi.stubEnv('OJV_EXTENSION_ID', '')
    expect((await preview(input, productionAppOrigin)).status).toBe(404)

    vi.stubEnv('OJV_EXTENSION_ID', 'a'.repeat(32))
    vi.stubEnv('OJV_BROWSER_ENABLED', 'false')
    expect((await preview(input, productionAppOrigin)).status).toBe(404)

    vi.stubEnv('OJV_BROWSER_ENABLED', 'true')
    generateText.mockResolvedValueOnce({ output: {
      cuantia: { pesos: null, texto: null, pagina: null },
      demandantes: [], ejecutados: [], otrasPartes: [],
    } })
    expect((await preview(input, productionAppOrigin)).status).toBe(200)
    expect(generateText).toHaveBeenCalledTimes(1)
  })
})
