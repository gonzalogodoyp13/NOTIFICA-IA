import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { browserRetiroDigest, sha256Text, verifyDispatchTicket, type RetiroDispatchTicket } from '@/lib/ojv/retiro-dispatch'
import { retiroLiveDigest, signDispatchTicket } from '@/lib/ojv/retiro-authorization'
import type { RetiroLiveSnapshot } from '@/lib/ojv/retiro-operation'

const dispatchKey = generateKeyPairSync('ed25519')
const publicKey = dispatchKey.publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
const identityKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey
const snapshot: RetiroLiveSnapshot = {
  matter: 'Civil', rit: 'C-77-2099-D', court: 'Tribunal de ejemplo', book: 'Principal',
  portalDate: '19-11-2099', corteId: '1', tribunalId: '2',
  assignments: [{ row: randomUUID(), party: 'DDO. Prueba', action: 'Embargo' }],
}

afterEach(() => vi.unstubAllGlobals())

async function fixture(desktop = false, pending?: boolean) {
  vi.stubGlobal('__OJV_RETIRO_DISPATCH_PUBLIC_KEY__', publicKey)
  vi.stubGlobal('__OJV_RECEPTOR_PUBLIC_KEY__', identityKey.export({ format: 'der', type: 'spki' }).toString('base64'))
  vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }))
  vi.resetModules()
  const { createRetiroDispatch } = await import('../../browser-extension/ojv/retiro-portal.js')
  let profile = true
  let profileRut = '12345678-5'
  let paired = true
  let editing = false
  let extraSelection = ''
  let selected = ''
  let modal: string | undefined
  let success = true
  let saveWorks = true
  let desktopWorks = true
  let reportReady!: () => void
  const ready = new Promise<void>(resolve => { reportReady = resolve })
  let observeClick: ((event: { isTrusted: boolean; target: unknown }) => void) | undefined
  const edit = vi.fn(() => { editing = true })
  const save = vi.fn(() => {
    if (!saveWorks) return
    editing = false
    selected = select.value === '1' ? 'Embargo' : ''
  })
  const submit = vi.fn(() => { modal = success ? 'Retiro exitoso. Instrucciones de ejemplo.' : 'Respuesta desconocida' })
  const attrs = new Map<string, string>()
  const confirmationButton = {
    textContent: 'Retirar', click: submit, contains: (target: unknown) => target === confirmationButton,
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => attrs.set(name, value),
    removeAttribute: (name: string) => attrs.delete(name),
  }
  const desktopClick = vi.fn(async (_client: string, nonce: string, deadline: number) => {
    expect(confirmationButton.getAttribute('aria-label')).toBe('Retirar · Notifica IA ' + nonce)
    expect(deadline).toBeGreaterThan(Date.now())
    if (!desktopWorks) throw new Error('desktop guard')
    observeClick?.({ isTrusted: true, target: confirmationButton })
    submit()
  })
  const confirmationDialog = {
    get textContent() { return modal },
    contains: () => false,
    querySelectorAll: () => modal?.startsWith('Retiro exitoso')
      ? [{ textContent: 'OK', click: () => { modal = undefined } }]
      : [confirmationButton, { textContent: 'Cancelar' }],
  }
  const start = vi.fn(() => { modal = '¿Está seguro que desea efectuar el retiro?' })
  const select = { options: [{ value: '1', textContent: 'Embargo', disabled: false }], value: '' }
  const saveButton = { click: save }
  const row = {
    get cells() { return [{ textContent: 'DDO. Prueba' }, { textContent: selected }] },
    querySelector: () => editing ? select : null,
    querySelectorAll: (selector: string) => selector.includes('select') ? editing ? [select] : [] :
      selector.includes('edit-button') ? [{ click: edit }] :
        selector.includes('update-button') && editing ? [saveButton] : [],
  }
  const otherRow = {
    get cells() { return [{ textContent: 'DTE. Ejemplo' }, { textContent: extraSelection }] },
    querySelector: () => null,
  }
  const grid = { rows: [row, otherRow] }
  vi.stubGlobal('document', {
    addEventListener: (_type: string, callback: typeof observeClick) => { observeClick = callback },
    removeEventListener: () => { observeClick = undefined },
    querySelectorAll: (query: string) => query.startsWith('#formMisDatos')
      ? profile ? [{ textContent: `Rut ${profileRut}`, getClientRects: () => [1] }] : []
      : modal ? [confirmationDialog] : [],
  })
  const ensureTarget = vi.fn()
  const adapter = createRetiroDispatch({
    capture: () => snapshot, reopen: async () => { profile = false; return ensureTarget },
    changed: async (action: () => void, ready: () => boolean) => {
      action()
      if (!ready()) throw new Error('OJV response not confirmed')
    },
    gridRows: (grid: { rows: unknown[] }) => grid.rows,
    field: (id: string) => id === 'gridRet' ? grid : { textContent: 'Retirar', click: start },
    visible: (node: unknown) => !!node,
    label: (node: { textContent?: string }) => node.textContent ?? '',
    choose: (select: { value: string }, value: string) => { select.value = value },
    requirePair: async (_client: string, awaitingConfirmation?: boolean) => {
      if (!paired) throw new Error('pair revoked')
      if (awaitingConfirmation) reportReady()
    },
    clickDesktop: desktop ? desktopClick : undefined,
    verifyPending: pending === undefined ? undefined : async () => pending,
    fail: (message?: string) => { throw new Error(message ?? 'Stale Retiro') },
  })
  const id = randomUUID()
  const actor = 'paired-tab'
  const started = await adapter.dispatch({ action: 'retirarStart', id, snapshot }, actor)
  if (!('context' in started) || !started.context) throw new Error('No Retiro context')
  const { context } = started
  const proofRequest = { action: 'retirarProof', id, context, nonce: 'a'.repeat(64) }
  await adapter.dispatch({ ...proofRequest, phase: 'prepare' }, actor)
  const proof = await adapter.dispatch({ ...proofRequest, phase: 'claim', nonce: 'b'.repeat(64) }, actor)
  if (!('proof' in proof)) throw new Error('No receptor proof')
  const claims = { id, context, digest: retiroLiveDigest(snapshot), proofDigest: await sha256Text(proof.proof),
    expiresAt: Date.now() + 30_000 }
  const ticket = signDispatchTicket(claims, dispatchKey.privateKey)
  return { ticket, edit, save, start, submit, ensureTarget, ready, desktopClick, confirmationButton,
  failDesktop: () => { desktopWorks = false },
  apply: (ticket: RetiroDispatchTicket, client = actor) =>
    adapter.dispatch({ action: 'retirarAssist', ticket }, client),
  pressFinal: (isTrusted = true) => {
    observeClick?.({ isTrusted, target: confirmationButton })
    submit()
  },
  dismiss: () => { modal = undefined },
  changeRut: () => { profileRut = '11111111-1' }, revokePair: () => { paired = false },
  selectExtra: () => { extraSelection = 'Certificación' }, loseResponse: () => { success = false },
  failSave: () => { saveWorks = false },
  }
}

it('saves the reviewed row and waits for a manual confirmation and an affirmative portal response', async () => {
  expect(await browserRetiroDigest(snapshot)).toBe(retiroLiveDigest(snapshot))
  const demo = await fixture()
  expect(await verifyDispatchTicket(demo.ticket, publicKey)).toBe(true)
  const result = demo.apply(demo.ticket)
  await demo.ready
  expect(demo.submit).not.toHaveBeenCalled()
  demo.pressFinal()
  await expect(result).resolves.toEqual({ outcome: 'acknowledged' })
  expect(demo.ensureTarget).toHaveBeenCalled()
  for (const click of [demo.edit, demo.save, demo.start, demo.submit]) expect(click).toHaveBeenCalledTimes(1)
  await expect(demo.apply(demo.ticket)).rejects.toThrow()
  expect(demo.submit).toHaveBeenCalledTimes(1)
})

it.each([true, false])('uses the guarded desktop click once and cleans up the marker (host accepts: %s)', async accepts => {
  const demo = await fixture(true)
  if (!accepts) demo.failDesktop()
  await expect(demo.apply(demo.ticket)).resolves.toEqual(accepts
    ? { outcome: 'acknowledged' }
    : { outcome: 'uncertain', failedStep: 'desktop-confirmation' })
  expect(demo.desktopClick).toHaveBeenCalledTimes(1)
  expect(demo.submit).toHaveBeenCalledTimes(accepts ? 1 : 0)
  expect(demo.confirmationButton.getAttribute('aria-label')).toBeNull()
  await expect(demo.apply(demo.ticket)).rejects.toThrow()
  expect(demo.desktopClick).toHaveBeenCalledTimes(1)
})

it.each([true, false])('preserves OJV acknowledgment after the pending lookup (%s)', async pending => {
  const demo = await fixture(true, pending)
  await expect(demo.apply(demo.ticket)).resolves.toEqual({ outcome: 'acknowledged', pendingVerified: pending })
  expect(demo.submit).toHaveBeenCalledTimes(1)
})

it('rejects altered, stale, and wrong-tab receipts before opening any portal editor', async () => {
  const changed = await fixture()
  await expect(changed.apply({ ...changed.ticket, claims: { ...changed.ticket.claims, digest: 'f'.repeat(64) } }))
    .resolves.toEqual({ outcome: 'uncertain', failedStep: 'verify-ticket' })
  const stale = await fixture()
  const expired = signDispatchTicket({ ...stale.ticket.claims, expiresAt: Date.now() }, dispatchKey.privateKey)
  await expect(stale.apply(expired)).resolves.toEqual({ outcome: 'uncertain', failedStep: 'verify-ticket' })
  const wrongTab = await fixture()
  await expect(wrongTab.apply(wrongTab.ticket, 'other-tab')).rejects.toThrow()
  for (const demo of [changed, stale, wrongTab]) expect(demo.edit).not.toHaveBeenCalled()
})

it('blocks account changes, revoked pairings, and an unrelated preselected row', async () => {
  const identity = await fixture()
  identity.changeRut()
  await expect(identity.apply(identity.ticket)).resolves.toEqual({ outcome: 'uncertain', failedStep: 'verify-ticket' })
  const pair = await fixture()
  pair.revokePair()
  await expect(pair.apply(pair.ticket)).resolves.toEqual({ outcome: 'uncertain', failedStep: 'verify-pair' })
  const extra = await fixture()
  extra.selectExtra()
  await expect(extra.apply(extra.ticket)).resolves.toEqual({ outcome: 'uncertain', failedStep: 'check-assignments' })
  for (const demo of [identity, pair, extra]) expect(demo.start).not.toHaveBeenCalled()
})

it('returns uncertain when the portal does not acknowledge the final click', async () => {
  const demo = await fixture()
  demo.loseResponse()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  try {
    const result = demo.apply(demo.ticket)
    await demo.ready
    demo.pressFinal()
    await vi.advanceTimersByTimeAsync(11_200)
    await expect(result).resolves.toEqual({ outcome: 'uncertain', failedStep: 'read-success' })
  } finally {
    vi.useRealTimers()
  }
  await expect(demo.apply(demo.ticket)).rejects.toThrow()
  expect(demo.submit).toHaveBeenCalledTimes(1)
})

it.each(['synthetic click', 'cancelled dialog'] as const)('does not acknowledge a %s', async scenario => {
  const demo = await fixture()
  const result = demo.apply(demo.ticket)
  await demo.ready
  if (scenario === 'synthetic click') demo.pressFinal(false)
  // Both paths remove the original confirmation dialog in OJV.
  demo.dismiss()
  await expect(result).resolves.toEqual({ outcome: 'uncertain', failedStep: 'manual-confirmation' })
  expect(demo.submit).toHaveBeenCalledTimes(scenario === 'synthetic click' ? 1 : 0)
})

it('reports when the green check does not save the action and leaves Retirar untouched', async () => {
  const demo = await fixture()
  demo.failSave()
  await expect(demo.apply(demo.ticket)).resolves.toEqual({ outcome: 'uncertain', failedStep: 'save-action' })
  expect(demo.save).toHaveBeenCalledTimes(1)
  expect(demo.start).not.toHaveBeenCalled()
  expect(demo.submit).not.toHaveBeenCalled()
})
