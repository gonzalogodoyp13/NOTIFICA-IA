import { expect, it } from 'vitest'
import { createDevolucionDemo, demoPdfLimit, loadDemoArchivePdf, prepareDemoPdf, type DemoReview,
  type DemoReturnRow } from '@/lib/ojv/devolucion-demo'
import { createDemo } from '@/lib/ojv/pilot-demo'
import { browserAction } from '@/lib/ojv/browser-protocol'

const rows: DemoReturnRow[] = [
  { id: 'first', party: 'DDO. Prueba', action: 'Embargo', outcomes: [{ id: 'failed', label: 'Fallida' }] },
  { id: 'second', party: 'DTE. Ejemplo', action: 'Certificación', outcomes: [{ id: 'cert', label: 'Certificación' }] },
]
const setup = (now?: () => number, expiresAt?: number) => {
  const store = createDevolucionDemo(now)
  const recordId = 'record-a'
  store.register(recordId, rows, 'pending', expiresAt)
  const base = () => ({ id: crypto.randomUUID(), recordId, revision: store.get(recordId).revision })
  return { store, recordId, base }
}

it('checks PDF content, length and exact reviewed bytes independently of signing', async () => {
  const { store, recordId, base } = setup()
  const archive = await loadDemoArchivePdf(recordId, rows[0])
  const local = await prepareDemoPdf('evidence.pdf', archive.bytes)
  expect(local.digest).toBe(archive.digest)
  expect((await loadDemoArchivePdf(recordId, rows[0])).digest).toBe(archive.digest)
  const command = { ...base(), action: 'attach', rowId: 'first', outcome: 'failed', pdf: local } as const
  await expect(store.apply({ ...command, pdf: { ...local, digest: '0'.repeat(64) } })).rejects.toThrow(/bytes/)
  await expect(prepareDemoPdf('bad.pdf', new TextEncoder().encode('%PDF-bad'))).rejects.toThrow()
  await expect(prepareDemoPdf('bad.png', archive.bytes)).rejects.toThrow()
  await expect(prepareDemoPdf('large.pdf', new Uint8Array(demoPdfLimit + 1))).rejects.toThrow(/10 MiB/)
  expect(store.get(recordId).rows[0].attachment).toBeUndefined()
  const result = await store.apply(command)
  expect(result.rows[0].attachment).toEqual({ name: 'evidence.pdf', size: local.size, digest: local.digest, source: 'local' })
})

it('preserves the successful row after rejection on another and only closes with all evidence', async () => {
  const { store, recordId, base } = setup()
  const [first, second] = await Promise.all(rows.map(row => loadDemoArchivePdf(recordId, row)))
  const one = { action: 'attach', rowId: 'first', outcome: 'failed', pdf: first } as const
  const two = { action: 'attach', rowId: 'second', outcome: 'cert', pdf: second } as const
  await expect(store.apply({ ...base(), action: 'close' })).rejects.toThrow(/Todas/)
  await expect(store.apply({ ...base(), ...one, pdf: second })).rejects.toThrow(/versión/)
  await expect(store.apply({ ...base(), ...one, pdf: { ...first, version: 'v0' } })).rejects.toThrow(/versión/)
  await expect(store.apply({ ...base(), ...two, outcome: 'failed' })).rejects.toThrow(/estado/)
  await store.apply({ ...base(), ...one })
  await expect(store.apply({ ...base(), action: 'eliminate' })).rejects.toThrow(/asociado/)
  await expect(store.apply({ ...base(), action: 'close' })).rejects.toThrow(/Todas/)
  await expect(store.apply({ ...base(), ...one })).rejects.toThrow(/ya tiene/)
  const rejected = await store.apply({ ...base(), ...two }, 'rejected')
  expect(rejected.history.at(-1)?.status).toBe('rejected')
  expect(rejected.rows.map(row => row.attachment?.digest)).toEqual([first.digest, undefined])
  await store.apply({ ...base(), ...two })
  const closed = await store.apply({ ...base(), action: 'close' })
  expect(closed.state).toBe('closed')
  expect(closed.rows.map(row => row.outcome)).toEqual(['failed', 'cert'])
  expect(closed.history.map(event => event.status)).toEqual(['verified', 'rejected', 'verified', 'verified'])
})

it('blocks duplicate dispatch and a stale elimination review after another view associates a PDF', async () => {
  const { store, recordId, base } = setup()
  const pdf = await loadDemoArchivePdf(recordId, rows[0])
  const eliminate: DemoReview = { ...base(), action: 'eliminate' }
  const attach: DemoReview = { ...base(), action: 'attach', rowId: 'first', outcome: 'failed', pdf }
  const [first, duplicate] = await Promise.allSettled([store.apply(attach), store.apply(attach)])
  expect(first.status).toBe('fulfilled')
  expect(duplicate.status).toBe('rejected')
  await expect(store.apply(eliminate)).rejects.toThrow(/cambió/)
  expect(store.get(recordId).history).toHaveLength(1)
})

it('reconciles a unique lost response without dispatching again and freezes an unproven result', async () => {
  const { store, recordId, base } = setup()
  const pdf = await loadDemoArchivePdf(recordId, rows[0])
  await store.apply({ ...base(), action: 'attach', rowId: 'first', outcome: 'failed', pdf }, 'lost-success')
  await expect(store.apply({ ...base(), action: 'close' })).rejects.toThrow(/pendiente/)
  expect(store.reconcile(recordId).history.map(event => event.status)).toEqual(['uncertain', 'verified'])
  expect(store.reconcile(recordId).history).toHaveLength(2)
  const second = await loadDemoArchivePdf(recordId, rows[1])
  await store.apply({ ...base(), action: 'attach', rowId: 'second', outcome: 'cert', pdf: second }, 'interrupted')
  expect(store.reconcile(recordId).history.at(-1)?.status).toBe('uncertain')
  expect(store.get(recordId).rows[1].attachment).toBeUndefined()
})

it('rechecks expiry and preserves elimination history as a separate terminal state', async () => {
  let now = 1
  const { store, recordId, base } = setup(() => now, 2)
  const reviewed = { ...base(), action: 'eliminate' } as const
  now = 2
  await expect(store.apply(reviewed)).rejects.toThrow()
  expect(store.get(recordId)).toMatchObject({ state: 'expired', history: [] })
  const eligible = setup()
  await eligible.store.apply({ ...eligible.base(), action: 'eliminate' })
  expect(eligible.store.get(eligible.recordId)).toMatchObject({ state: 'eliminated', history: [{ action: 'eliminate', status: 'verified' }] })
  expect(eligible.store.eliminated()).toEqual([eligible.recordId])
})

it('refreshes the synthetic search after closure and keeps live bridge commands read-only', async () => {
  const read = createDemo(true)
  const search = { op:'returns', court:'91', tribunal:'364', status:'Pendientes',
    query:{ letter:'C', number:'77', year:'2099' } } as const
  const initial = await read(search)
  if (initial.kind !== 'list') throw new Error('Missing simulated case')
  const id = initial.rows[0].id
  const detail = await read({ op:'detail', id })
  if (detail.kind !== 'detail') throw new Error('Missing simulated detail')
  const store = read.devolucion!
  const base = () => ({ id: crypto.randomUUID(), recordId: id, revision: store.get(id).revision })
  for (const row of store.get(id).rows) {
    await store.apply({ ...base(), action:'attach', rowId:row.id, outcome:row.outcomes[0].id,
      pdf:await loadDemoArchivePdf(id, row) })
  }
  await store.apply({ ...base(), action:'close' })
  const pending = await read({ op:'back', id:detail.back })
  expect(pending).toMatchObject({ kind:'list', page:'1' })
  if (pending.kind !== 'list') throw new Error('Missing simulated list')
  expect(pending.rows.some(row => row.id === id)).toBe(false)
  expect(await read({ ...search, status:'Realizadas' })).toMatchObject({ rows:[{ id }] })
  const history = await read({ op:'detail', id })
  expect(history).toMatchObject({ rows:[{ current:'Exitosa', outcomes:[] }, { current:'Certificación', outcomes:[] }] })
  for (const op of ['attachSignedPdf', 'closeRecord', 'eliminateRecord']) {
    expect(browserAction.safeParse({ action:'pilot', protocol:2, request:{ op, id } }).success).toBe(false)
  }
})
