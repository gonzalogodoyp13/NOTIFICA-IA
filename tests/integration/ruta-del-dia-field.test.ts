import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fieldActionSchema, fieldCaseHref, fieldDirectionsUrl, nextFieldStop } from '@/lib/ruta-del-dia/fieldRoute'
import type { FieldAction } from '@/lib/ruta-del-dia/fieldRoute'
import type { RoutePlan, RouteVisit } from '@/lib/ruta-del-dia/routePlan'
import { applyFieldAction, getFieldRoute } from '@/lib/ruta-del-dia/fieldService'

const { db, createNotification } = vi.hoisted(() => ({
  db: { $queryRaw: vi.fn(), $transaction: vi.fn(), diligencia: { findMany: vi.fn() }, rutaDiaria: { update: vi.fn() } },
  createNotification: vi.fn(),
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/prisma', () => ({ prisma: db }))
vi.mock('@/lib/api/server', () => ({
  ApiError: class extends Error {
    constructor(readonly code: string, message: string, readonly status: number) { super(message) }
  },
}))
vi.mock('@/lib/roles/workflowState', () => ({ isRoleWorkflowReadOnly: (status: string) => ['terminado', 'archivado'].includes(status) }))
vi.mock('@/lib/signing/transaction', () => ({ workflowTransaction: (_db: unknown, _context: unknown, run: (tx: typeof db) => unknown) => run(db) }))
vi.mock('@/lib/workflow/createNotification', () => ({ createWorkflowNotification: createNotification }))
vi.mock('@/lib/dashboard/time', () => ({ santiagoDateKey: () => '2026-12-02' }))

const date = '2026-12-02'
const owner = { id: 'receptor-1', officeId: 7 }
const target = { kind: 'reference' as const, source: 'manual_pin' as const, label: 'Cruce acordado', point: { coordinates: { latitude: -33.5, longitude: -70.7 } } }
const ana: RouteVisit = {
  diligenciaId: 'd1', candidateId: 'recipient:ana', rolId: 'case-1', rol: 'C-100-2026',
  name: 'Ana', address: 'Los Pinos 42, Depto. 3', comuna: 'Maipú', recipientId: 'ana', notificationId: null,
}
const juan: RouteVisit = { ...ana, candidateId: 'notification:n-juan', notificationId: 'n-juan', name: 'Juan', recipientId: 'juan' }
const elena: RouteVisit = { ...ana, candidateId: 'recipient:elena', name: 'Elena', recipientId: 'elena' }
type Document = { id: string; tipo: string; pdfId: string; estampoBase?: { categoria: string } }
type TestNotification = { id: string; ejecutadoId: string; meta: object; documentos: Document[] }
let row: { revision: number; plan: RoutePlan }
let notifications: TestNotification[]

function action(input: Omit<Extract<FieldAction, { candidateId: string }>, 'date' | 'revision'> | Omit<Extract<FieldAction, { stopId: string }>, 'date' | 'revision'>) {
  return applyFieldAction(owner, { ...input, date, revision: row.revision })
}

beforeEach(() => {
  vi.clearAllMocks()
  row = {
    revision: 1,
    plan: {
      mode: 'fixed', start: { kind: 'manual', address: 'Santiago' }, finish: { kind: 'start' }, firstStopId: null,
      stops: [
        { id: 'shared', target, visits: [ana, juan] },
        { id: 'second', target: { ...target, label: 'Segundo cruce' }, visits: [elena] },
      ],
      pending: [],
    },
  }
  notifications = [{
    id: 'n-juan', ejecutadoId: 'juan', meta: {},
    documentos: [{ id: 'e-juan', tipo: 'Estampo', pdfId: 'issued', estampoBase: { categoria: 'BUSQUEDA_NEGATIVA' } }],
  }]
  db.$queryRaw.mockImplementation(async () => [row])
  db.$transaction.mockImplementation(async run => run(db))
  db.diligencia.findMany.mockImplementation(async () => [{
    id: 'd1', rolId: 'case-1', estado: 'pendiente',
    rol: { estado: 'en_proceso', demanda: { officeId: 7, bancoId: null, ejecutados: [{ id: 'ana' }, { id: 'juan' }, { id: 'elena' }] } },
    notificaciones: notifications,
  }])
  db.rutaDiaria.update.mockImplementation(async ({ data }) => {
    row = { revision: row.revision + 1, plan: data.plan }
    return { revision: row.revision }
  })
  createNotification.mockImplementation(async (_tx, _owner, input) => {
    const created = { id: 'new-' + input.recipientId, ejecutadoId: input.recipientId, meta: {}, documentos: [] }
    notifications.push(created)
    return created
  })
})

describe('Ruta del día en terreno', () => {
  it('navigates to the confirmed destination and lets Maps use device location', () => {
    const pin = new URL(fieldDirectionsUrl(target))
    expect(pin.pathname).toBe('/maps/dir/')
    expect(pin.searchParams.get('destination')).toBe('-33.5,-70.7')
    expect(pin.searchParams.get('dir_action')).toBe('navigate')
    expect(pin.searchParams.has('origin')).toBe(false)
    expect(pin.searchParams.has('waypoints')).toBe(false)
    const place = new URL(fieldDirectionsUrl({ kind: 'address', source: 'google_maps', label: 'Los Pinos 42', point: { placeId: 'confirmed-id' } }))
    expect(place.searchParams.get('destination_place_id')).toBe('confirmed-id')
  })

  it('keeps the recorded negative outcome on a shared stop, advances on skip and allows resuming', async () => {
    let route = await getFieldRoute(owner, { date, ...row })
    expect(nextFieldStop(route.stops)?.id).toBe('shared')
    expect(route.stops[0].visits.map(visit => [visit.state, visit.negativeSearch])).toEqual([['pending', false], ['recorded', true]])

    await action({ action: 'skip', stopId: 'shared' })
    route = await getFieldRoute(owner, { date, ...row })
    expect(nextFieldStop(route.stops)?.id).toBe('second')
    expect(route.stops[0].visits.map(visit => visit.state)).toEqual(['pending', 'recorded'])
    expect(createNotification).not.toHaveBeenCalled()

    await action({ action: 'resume', stopId: 'shared' })
    route = await getFieldRoute(owner, { date, ...row })
    expect(nextFieldStop(route.stops)?.id).toBe('shared')
  })

  it('creates a notification only on explicit start and reuses it on retry', async () => {
    await getFieldRoute(owner, { date, ...row })
    expect(createNotification).not.toHaveBeenCalled()
    const ref = { diligenciaId: ana.diligenciaId, candidateId: ana.candidateId }
    const href = fieldCaseHref('case-1', { diligenciaId: 'd1', notificationId: 'new-ana', step: 1 })

    expect(await action({ action: 'start', ...ref })).toEqual({ href })
    expect(await action({ action: 'start', ...ref })).toEqual({ href })
    expect(createNotification).toHaveBeenCalledTimes(1)
    expect((await getFieldRoute(owner, { date, ...row })).stops[0].visits[0].state).toBe('started')
  })

  it('does not count a draft date or receipt as completed until the receptor confirms the visit', async () => {
    const ref = { diligenciaId: ana.diligenciaId, candidateId: ana.candidateId }
    notifications.push({ id: 'recent', ejecutadoId: 'ana', meta: {}, documentos: [{ id: 'rec', tipo: 'Recibo', pdfId: 'receipt' }] })
    expect(await action({ action: 'start', ...ref })).toMatchObject({ href: expect.stringContaining('notificacionId=recent') })
    expect(createNotification).not.toHaveBeenCalled()
    await expect(action({ action: 'record', ...ref })).rejects.toMatchObject({ status: 409 })

    notifications.at(-1)!.meta = { ejecucion: { fecha: date } }
    let route = await getFieldRoute(owner, { date, ...row })
    expect(route.stops[0].visits[0]).toMatchObject({ state: 'started', executionSaved: true, canRecord: true })
    await action({ action: 'record', ...ref })
    route = await getFieldRoute(owner, { date, ...row })
    expect(route.stops[0].visits[0]).toMatchObject({ state: 'recorded', hasEstampo: false, workflowHref: expect.stringContaining('step=3') })
    expect(nextFieldStop(route.stops)?.id).toBe('second')
  })

  it('keeps ambiguous and voided notifications pending and rejects stale route commands', async () => {
    notifications = ['x', 'y'].map(id => ({ id, ejecutadoId: 'ana', meta: {}, documentos: [] }))
    const route = await getFieldRoute(owner, { date, ...row })
    expect(route.stops[0].visits.map(visit => visit.state)).toEqual(['unavailable', 'unavailable'])
    expect(nextFieldStop(route.stops)?.id).toBe('second')
    await expect(action({ action: 'start', diligenciaId: 'd1', candidateId: ana.candidateId })).rejects.toMatchObject({ status: 409 })
    await expect(applyFieldAction(owner, { date, revision: 2, action: 'skip', stopId: 'second' })).rejects.toMatchObject({ status: 409 })
    expect(createNotification).not.toHaveBeenCalled()
    expect(db.rutaDiaria.update).not.toHaveBeenCalled()
    expect(fieldActionSchema.safeParse({ date, revision: 1, action: 'skip', candidateId: 'recipient:ana' }).success).toBe(false)
  })
})
