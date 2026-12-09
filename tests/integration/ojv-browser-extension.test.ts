import { afterEach, expect, it, vi } from 'vitest'
import { createHash, randomUUID } from 'node:crypto'

import type { OjvCompetencia } from '@/lib/ojv/competencia'
import { requestOjvBrowser } from '@/lib/ojv/browser-client'
import { readOjvDetailHtml } from '@/lib/ojv/civil-html'

import manifest from '../../browser-extension/ojv/manifest.json'
import { appOrigin, browserBridge, ojvExtensionId, ojvOrigin, productionAppOrigin, workspacePath, type OjvBrowserAction } from '@/lib/ojv/browser-protocol'

type Listener = (message: unknown, sender: unknown, respond: (value: any) => void) => boolean | undefined

afterEach(() => vi.unstubAllGlobals())

it('only allows a history table without Folio for Cobranza', () => {
  const html = '<table><tr><th>Doc.</th><th>Trámite</th></tr><tr><td></td><td>Resolución</td></tr></table>'
  expect(readOjvDetailHtml(html, 'test', 'Cobranza').folios).toMatchObject([{ numero: null, tramite: 'Resolución' }])
  for (const competencia of ['Laboral', 'Penal', 'Familia'] as const) {
    expect(() => readOjvDetailHtml(html, 'test', competencia)).toThrow('No se encontró la tabla de folios OJV')
  }
})

it('uses the built extension ID directly on each attempt without a page bridge', async () => {
  const digest = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex')
  expect(ojvExtensionId).toBe(digest.slice(0, 32).replace(/[0-9a-f]/g, hex => String.fromCharCode(97 + parseInt(hex, 16))))

  const runtime = {
    lastError: undefined as { message: string } | undefined,
    sendMessage: vi.fn((_id, _message, reply) => reply()),
  }
  vi.stubGlobal('window', { chrome: { runtime }, location: { origin: appOrigin }, setTimeout, clearTimeout })
  const config = { origin: appOrigin, extensionId: ojvExtensionId }
  await expect(requestOjvBrowser({ action: 'status' }, config)).rejects.toMatchObject({ code: 'extension' })
  runtime.sendMessage.mockImplementation((_id, _message, reply) => reply({ ok: true, value: null }))
  await expect(requestOjvBrowser({ action: 'status' }, config)).resolves.toBeNull()
  expect(runtime.sendMessage).toHaveBeenLastCalledWith(
    ojvExtensionId, { bridge: browserBridge, action: { action: 'status' } }, expect.any(Function),
  )
  const productionConfig = { origin: productionAppOrigin, extensionId: 'a'.repeat(32) }
  await expect(requestOjvBrowser({ action: 'status' }, productionConfig)).rejects.toMatchObject({ code: 'origin' })
  vi.stubGlobal('window', { chrome: { runtime }, location: { origin: productionAppOrigin }, setTimeout, clearTimeout })
  await expect(requestOjvBrowser({ action: 'status' }, productionConfig)).resolves.toBeNull()
  expect(runtime.sendMessage).toHaveBeenLastCalledWith(
    productionConfig.extensionId, { bridge: browserBridge, action: { action: 'status' } }, expect.any(Function),
  )
})

const competencias: [OjvCompetencia, string, string, boolean, boolean][] = [
  ['Corte Suprema', '1', 'Suprema', false, false],
  ['Corte Apelaciones', '2', 'Apelaciones', true, false],
  ['Civil', '3', 'Civil', true, true],
  ['Laboral', '4', 'Laboral', true, true],
  ['Penal', '5', 'Penal', true, true],
  ['Cobranza', '6', 'Cobranza', true, true],
  ['Familia', '7', 'Familia', true, true],
]

it.each(competencias)('routes %s lookup, detail and PDF through the paired tab', async (competencia, code, suffix, hasCourt, hasTribunal) => {
  const directory = '/relator/' + suffix.toLowerCase()
  const book = competencia === 'Corte Apelaciones' ? '28' : 'C'
  const caseNumber = competencia === 'Corte Apelaciones' ? 'Civil-77-2099' : hasCourt ? 'C-77-2099' : '77-2099'

  vi.resetModules()
  const store: Record<string, unknown> = {}
  let appListener: Listener | undefined
  const internalListeners: Listener[] = []
  let toolbar: (tab: { id: number, url: string }) => Promise<void>
  let tabRemoved: (tabId: number) => Promise<void>
  let receiverAvailable = true
  const testedOrigin = competencia === 'Civil' ? appOrigin : productionAppOrigin
  vi.stubGlobal('__OJV_BUILD_ORIGIN__', testedOrigin)
  const appSender = { origin: testedOrigin, frameId: 0, tab: { id: 10 }, url: testedOrigin + '/roles/workspace-demo' }
  const intakeSender = { ...appSender, url: testedOrigin + '/demandas/nueva?rol=77-2099' }
  const portalUrl = ojvOrigin + '/indexN.php'
  let currentPortalUrl = portalUrl
  const sendTo = (listener: Listener, message: unknown, sender: unknown) => new Promise<any>(resolve => {
    if (!listener(message, sender, resolve)) resolve(undefined)
  })
  const openTab = vi.fn(async () => ({ id: 30 }))
  const injectPortal = vi.fn(async () => { receiverAvailable = true })
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'fixture-extension',
      getManifest: () => manifest,
      onMessageExternal: { addListener: (listener: Listener) => { appListener = listener } },
      onMessage: { addListener: (listener: Listener) => { internalListeners.push(listener) } },
    },
    action: {
      onClicked: { addListener: (listener: typeof toolbar) => { toolbar = listener } },
      setBadgeText: vi.fn(async () => undefined),
    },
    storage: { session: {
      get: async () => ({ ...store }),
      set: async (value: Record<string, unknown>) => Object.assign(store, value),
      remove: async (key: string) => { delete store[key] },
    } },
    tabs: {
      create: openTab,
      get: async (tabId: number) => ({ url: tabId === appSender.tab.id ? appSender.url : currentPortalUrl }),
      onRemoved: { addListener: (listener: typeof tabRemoved) => { tabRemoved = listener } },
      sendMessage: async (id: number, message: unknown) => {
        expect(id).toBe(20)
        if (!receiverAvailable) throw new Error('Receiving end does not exist')
        return (await Promise.all(internalListeners.map(listener =>
          sendTo(listener, message, { id: 'fixture-extension' }),
        ))).find(reply => reply !== undefined)
      },
    },
    scripting: { executeScript: injectPortal },
  })
  const top = {}
  vi.stubGlobal('window', { top })
  Object.assign(window, { top: window })
  vi.stubGlobal('location', { origin: ojvOrigin })
  let signedIn = false
  vi.stubGlobal('document', {
    querySelectorAll: () => signedIn ? [{ textContent: 'Mi Consulta de Receptor', getAttribute: () => null }] : [],
  })
  let denied = false
  const hasFolio = competencia !== 'Cobranza'
  let pdfToken = 'raw.folio.signature'
  let duplicateHistory = false
  const upstream = vi.fn(async (url: URL, options: RequestInit) => {
    expect(url.origin).toBe(ojvOrigin)
    if (url.pathname === directory + '/documentos/docu.php' || url.pathname === directory + '/documentos/docuS.php') {
      const textDocument = url.pathname.endsWith('/docu.php')
      expect(options).toMatchObject({ credentials: 'same-origin', redirect: 'manual', cache: 'no-store' })
      expect(url.searchParams.get(textDocument ? 'valorEncTxtDmda' : 'dtaDoc')).toBe(textDocument ? 'raw.demanda.signature' : pdfToken)
      return denied ? new Response('<p>Acceso denegado</p>', { headers: { 'Content-Type': 'text/html' } })
        : new Response('%PDF-1.7 fixture', { headers: { 'Content-Type': 'application/pdf' } })
    }
    expect(options).toMatchObject({ credentials: 'same-origin', method: 'POST', redirect: 'manual' })
    const body = Object.fromEntries(options.body as URLSearchParams)
    if (denied) return new Response('<p>Acceso denegado</p>')
    if (url.pathname === '/relator/cargaCombos/cargaComboCortes.php') {
      expect(body).toEqual({ codCompetencia: code, cargo: '3' })
      return new Response('<option value="901">Corte sintética</option>')
    }
    if (url.pathname === '/combosJSON/leeTrib.php') {
      expect(body).toEqual({ codCompetencia: code, codCorte: '901', tipoBusqueda: '1' })
      return Response.json([{ COD_TRIBUNAL: '9001', GLS_TRIBUNAL: 'Tribunal sintético' }])
    }
    if (url.pathname === '/ADIR_871/json/cmbTipos.php') {
      expect(competencia).toBe('Corte Apelaciones')
      expect(body).toEqual({ codCompetencia: '2', codCorte: '901', codAnho: '2099' })
      return new Response('<option value="0">Todos</option><option value="28">Civil</option>')
    }
    if (url.pathname === directory + '/consultaRit' + suffix + '.php') {
      expect(body).toMatchObject({
        competencia: code, conRolCausa: '77', conEraCausa: '2099',
      })
      expect(body.conCorte).toBe(hasCourt ? '901' : undefined)
      expect(body.conTribunal).toBe(hasTribunal ? '9001' : undefined)
      expect(body.conTipoCausa).toBe(hasCourt ? book : undefined)
      if (competencia === 'Corte Suprema') expect(body.conTipoBus).toBe('0')
      if (competencia === 'Corte Apelaciones') expect(body.conTipoBusApe).toBe('0')
      return new Response(`<table><tr><th>ROL</th><th>Caratulado</th><th></th></tr><tr><td>${caseNumber}</td><td>Ejemplo/Pérez</td><td><i onclick="detalleCausa${suffix}('raw.case.signature','unused');"></i></td></tr></table>`)
    }
    expect(url.pathname).toBe(directory + '/modal/causa' + suffix + '.php')
    const value = (options.body as URLSearchParams).get('dtaCausa')
    expect(['raw.case.signature', 'raw.apremio.signature']).toContain(value)
    const cuadernos = hasTribunal ? '<select id="selCuaderno"><option value="raw.principal.signature">Principal</option>' +
      '<option value="raw.apremio.signature">Apremio</option></select>' : ''
    return new Response(`${cuadernos}
      ${competencia === 'Civil' ? `<a href="${directory}/documentos/docu.php?valorEncTxtDmda=raw.demanda.signature">Texto de demanda</a>` : ''}
      <table><tr>${hasFolio ? '<th>Folio</th>' : ''}<th>Doc.</th><th>Trámite</th><th>Desc. Trámite</th><th>Fec. Trámite.</th></tr>
      <tr>${hasFolio ? '<td>1</td>' : ''}
      <td><form action="${directory}/documentos/docuS.php"><input name="dtaDoc" value="${pdfToken}"></form></td>
      <td>Resolución</td><td>Folio sintético</td><td>27/11/2026</td></tr>
      ${duplicateHistory ? `<tr><td><a href="${directory}/documentos/docuS.php?dtaDoc=raw.other.signature">PDF</a></td>
        <td>Resolución</td><td>Folio sintético</td><td>27/11/2026</td></tr>` : ''}
      </table>`)
  })
  vi.stubGlobal('fetch', upstream)
  await import('../../browser-extension/ojv/background.js')
  await import('../../browser-extension/ojv/portal.js')

  const send = (action: OjvBrowserAction, sender = appSender) => sendTo(appListener!, { bridge: browserBridge, action }, sender)
  expect(await send({ action: 'status' })).toMatchObject({ ok: false, code: 'pair' })
  expect(await send({ action: 'prepare' }, { ...appSender, url: 'https://foreign.invalid/roles/workspace-demo' })).toBeUndefined()
  expect(await send({ action: 'prepare' }, { ...appSender, origin: 'http://localhost:3001' })).toBeUndefined()
  const wrongTarget = testedOrigin === appOrigin ? productionAppOrigin : appOrigin
  expect(await send({ action: 'prepare' }, { ...appSender, origin: wrongTarget, url: wrongTarget + '/roles/workspace-demo' })).toBeUndefined()
  expect(await send({ action: 'prepare' }, { ...appSender, frameId: 2 })).toBeUndefined()
  await send({ action: 'prepare' })
  await toolbar!({ id: 20, url: portalUrl })
  expect(await send({ action: 'status' })).toMatchObject({ ok: false, code: 'pair' })
  expect(upstream).not.toHaveBeenCalled()

  signedIn = true
  await toolbar!({ id: 20, url: portalUrl })
  expect(await send({ action: 'status' })).toMatchObject({ ok: true })
  if (competencia === 'Civil') {
    // Reload the background module while Chrome-owned session storage and tab bindings remain.
    const general = { ...appSender, url: testedOrigin + '/retiros-y-devoluciones' }
    const pilot = { action: 'pilotStatus', protocol: 2 } as const
    expect(await send(pilot, general)).toEqual({
      ok: true, value: { protocol: 2, version: manifest.version, retiro: true, devolucion: true, writes: false },
    })
    expect(await send(pilot, { ...general, url: testedOrigin + '/demandas/nueva' })).toBeUndefined()
    const receptor = { action: 'receptorProof', nonce: 'a'.repeat(64) } as const
    expect(await send(receptor, general)).toMatchObject({ ok: false, code: 'receptor' })
    expect(await send(receptor, { ...general, url: testedOrigin + '/demandas/nueva' })).toBeUndefined()
    expect(await send(receptor, { ...general, frameId: 2 })).toBeUndefined()
    const probe = { action: 'capabilities', protocol: 1 } as const
    expect(await send(probe, general)).toEqual({
      ok: true, value: { protocol: 1, retiro: false, devolucion: false, writes: false },
    })
    expect(await send({ action: 'courts', competencia }, general)).toBeUndefined()
    expect(await send(probe, { ...general, url: general.url + '/extra' })).toBeUndefined()
    expect(await sendTo(appListener!, { bridge: browserBridge, action: { ...probe, protocol: 2 } }, general)).toBeUndefined()
    expect(await sendTo(appListener!, { bridge: browserBridge, action: probe, extra: true }, general)).toBeUndefined()
    const pair = store.ojvPair as Record<string, unknown>
    const verifyPair = internalListeners[0]
    const check = { bridge: browserBridge, verifyRetiroPair: `${pair.id}:/roles/workspace-demo` }
    const courtSender = { id: 'fixture-extension', frameId: 0, url: portalUrl, tab: { id: 20 } }
    expect(await sendTo(verifyPair, check, courtSender)).toBe(false)
    expect(await sendTo(verifyPair, check, { ...courtSender, tab: { id: 30 } })).toBe(false)
    store.ojvPair = { ...pair, expiresAt: Date.now() }
    expect(await send(probe, general)).toMatchObject({ ok: false, code: 'pair' })
    expect(await send(receptor, general)).toMatchObject({ ok: false, code: 'pair' })
    expect(await sendTo(verifyPair, check, courtSender)).toBe(false)
    store.ojvPair = pair
    vi.resetModules()
    await import('../../browser-extension/ojv/background.js')
    expect(await send({ action: 'status' })).toMatchObject({ ok: true })
    receiverAvailable = false
    currentPortalUrl = 'https://other.invalid/'
    expect(await send({ action: 'status' })).toMatchObject({ ok: false, code: 'portal' })
    expect(injectPortal).not.toHaveBeenCalled()
    currentPortalUrl = portalUrl
    expect(await send({ action: 'status' })).toMatchObject({ ok: true })
    expect(injectPortal).toHaveBeenCalledWith({ target: { tabId: 20, frameIds: [0] }, files: ['portal.js'] })
  }
  expect(await send({ action: 'courts', competencia }, { ...appSender, tab: { id: 11 } })).toMatchObject({ ok: false, code: 'pair' })
  expect(await send({ action: 'courts', competencia })).toMatchObject({ value: hasCourt ? [{ id: '901' }] : [] })
  if (hasTribunal) {
    expect(await send({ action: 'tribunals', competencia, court: '901' })).toMatchObject({ value: [{ id: '9001' }] })
  }
  if (competencia === 'Corte Apelaciones') {
    expect(await send({ action: 'appealTypes', court: '901', year: '2099' })).toMatchObject({
      value: [{ id: '28', nombre: 'Civil' }],
    })
  }
  const search: OjvBrowserAction = { action: 'search', competencia, rol: '77', year: '2099',
    ...(hasCourt && { court: '901', book }),
    ...(hasTribunal && { tribunal: '9001' }),
  }
  const result = await send(search)
  expect(result.value.handle).not.toContain('raw.')
  const initial = await send({ action: 'detail', handle: result.value.handle })
  const apremio = initial.value.cuadernos[1]
  if (hasTribunal) expect(apremio).toMatchObject({ nombre: 'Apremio' })
  else expect(initial.value.cuadernos).toEqual([])
  const detail = apremio ? await send({ action: 'detail', handle: apremio.handle }) : initial
  expect(JSON.stringify(detail)).not.toContain('raw.')
  expect(detail.value.folios[0]).toMatchObject({
    numero: hasFolio ? 1 : null, tramite: 'Resolución', descripcionTramite: 'Folio sintético', fechaTramite: '27/11/2026',
  })
  if (!hasFolio) {
    pdfToken = 'raw.refreshed.signature'
    duplicateHistory = true
    expect(await send({ action: 'pdf', handle: detail.value.folios[0].handle })).toMatchObject({ ok: false, code: 'document' })
    expect(openTab).not.toHaveBeenCalled()
    duplicateHistory = false
  }
  expect(await send({ action: 'pdf', handle: detail.value.folios[0].handle })).toEqual({ ok: true, value: null })
  expect(openTab).toHaveBeenCalledWith({
    url: ojvOrigin + directory + '/documentos/docuS.php?dtaDoc=' + pdfToken, openerTabId: 10,
  })
  denied = true
  expect(await send({ action: 'pdf', handle: detail.value.folios[0].handle })).toMatchObject({ ok: false, code: 'session' })
  expect(openTab).toHaveBeenCalledTimes(1)
  expect(await send({ action: 'pdf', handle: detail.value.folios[0].handle })).toMatchObject({ ok: false, code: 'case' })
  denied = false
  const intakeResult = await send(search, intakeSender)
  expect(intakeResult.value.caratula).toBe('Ejemplo/Pérez')
  const intakeDetail = await send({ action: 'detail', handle: intakeResult.value.handle }, intakeSender)
  const readAction: OjvBrowserAction = { action: 'readPdf', handle: intakeDetail.value.demanda ?? intakeDetail.value.folios[0].handle }
  expect(await send(readAction)).toBeUndefined()
  expect(await send(readAction, { ...intakeSender, tab: { id: 11 } })).toMatchObject({ ok: false, code: 'pair' })
  expect(await send(readAction, intakeSender)).toEqual({ ok: true, value: btoa('%PDF-1.7 fixture') })
  expect(openTab).toHaveBeenCalledTimes(1)
  await tabRemoved!(20)
  expect(await send({ action: 'status' })).toMatchObject({ ok: false, code: 'pair' })
})

it.each(['connected', 'navigated', 'closed', 'revoked', 'desktop', 'desktop-not-focused', 'desktop-expired'] as const)(
  'requires the live Notifica IA page before the final OJV click (%s)',
  async scenario => {
    vi.resetModules()
    const pair = { id: randomUUID(), appTab: 10, ojvTab: 20, expiresAt: Date.now() + 60_000 }
    let storedPair: typeof pair | undefined = pair
    let verify: Listener | undefined
    let externalMessage: Listener | undefined
    let acceptPort: ((port: unknown) => void) | undefined
    const portalUrl = ojvOrigin + '/indexN.php'
    const appSender = { origin: appOrigin, frameId: 0, tab: { id: pair.appTab }, url: appOrigin + workspacePath }
    const courtSender = { id: 'fixture-extension', frameId: 0, tab: { id: pair.ojvTab }, url: portalUrl }
    const finalClick = vi.fn()
    const manualReady = vi.fn()
    const desktop = scenario.startsWith('desktop')
    vi.stubGlobal('__OJV_NATIVE_CONFIRM_ENABLED__', desktop)
    const nonce = randomUUID()
    let activeTab = pair.appTab
    const clickNative = vi.fn(async () => ({ result: 'clicked' }))
    const activate = vi.fn(async (tab: number) => { activeTab = tab })
    const appLocation = { origin: appOrigin, pathname: workspacePath, search: '' }

    const appMessages: Array<(message: unknown) => void> = []
    const workerMessages: Array<(message: unknown) => void> = []
    const disconnectHandlers: Array<() => void> = []
    let disconnected = false
    function disconnect() {
      if (disconnected) return
      disconnected = true
      disconnectHandlers.forEach(listener => listener())
    }
    const makePort = (incoming: typeof appMessages, outgoing: typeof workerMessages) => ({
      onMessage: { addListener: (listener: (message: unknown) => void) => incoming.push(listener) },
      onDisconnect: { addListener: (listener: () => void) => disconnectHandlers.push(listener) },
      postMessage: (message: unknown) => {
        if (disconnected) throw new Error('The page connection closed')
        queueMicrotask(() => { if (!disconnected) outgoing.forEach(listener => listener(message)) })
      },
      disconnect,
    })
    const sendFromApp = vi.fn()
    const runtime = {
      id: 'fixture-extension',
      sendMessage: sendFromApp,
      sendNativeMessage: clickNative,
      connect: vi.fn((_id: string, { name }: { name: string }) => {
        acceptPort!({ ...makePort(workerMessages, appMessages), name, sender: appSender })
        return makePort(appMessages, workerMessages)
      }),
      onConnectExternal: { addListener: (listener: typeof acceptPort) => { acceptPort = listener } },
      onMessageExternal: { addListener: (listener: Listener) => { externalMessage = listener } },
      onMessage: { addListener: (listener: Listener) => { verify = listener } },
    }
    const readTab = vi.fn(async (tabId: number) => ({
      id: tabId, windowId: 1, active: activeTab === tabId,
      ...(tabId === pair.ojvTab ? { url: portalUrl } : {}),
    }))
    let finishPortal!: (maySubmit: boolean) => void
    const portalOutcome = new Promise<boolean>(resolve => { finishPortal = resolve })
    vi.stubGlobal('chrome', {
      runtime,
      action: { onClicked: { addListener() {} } },
      storage: { session: { get: async () => ({ ojvPair: storedPair }) } },
      windows: { get: async () => ({ focused: scenario !== 'desktop-not-focused' }) },
      tabs: {
        get: readTab, update: activate, onRemoved: { addListener() {} },
        sendMessage: async (_tab: number, message: { client: string }) => {
          const check = (sender = courtSender, extra: Record<string, unknown> = {}) => new Promise<unknown>(done => {
            if (!verify!({ bridge: browserBridge, verifyRetiroPair: message.client, ...extra }, sender, done)) done(undefined)
          })
          expect(await check({ ...courtSender, tab: { id: 99 } })).toBe(false)
          expect(await check()).toBe(true)
          if (scenario === 'navigated') appLocation.pathname = '/dashboard'
          if (scenario === 'closed') disconnect()
          if (scenario === 'revoked') storedPair = undefined
          const request = desktop ? {
            nativeRetiroNonce: nonce,
            desktopDeadline: Date.now() + (scenario === 'desktop-expired' ? -1 : 8000),
          } : { awaitingConfirmation: true }
          const maySubmit = await check(courtSender, request)
          if (desktop) expect(await check(courtSender, request)).toBe(false)
          if (maySubmit) finalClick()
          finishPortal(maySubmit === true)
          return { ok: true, value: { outcome: maySubmit ? 'acknowledged' : 'uncertain' } }
        },
      },
    })
    vi.stubGlobal('window', { chrome: { runtime }, location: appLocation, setTimeout, clearTimeout })
    await import('../../browser-extension/ojv/background.js')
    const action: OjvBrowserAction = { action: 'retirarAssist', ticket: {
      claims: { id: randomUUID(), context: randomUUID(), digest: 'a'.repeat(64), proofDigest: 'b'.repeat(64), expiresAt: Date.now() + 60_000 },
      signature: 'a'.repeat(86),
    } }
    const legacyReply = vi.fn()
    expect(externalMessage!({ bridge: browserBridge, action }, appSender, legacyReply)).toBeUndefined()
    expect(legacyReply).not.toHaveBeenCalled()
    const request = requestOjvBrowser(action, { extensionId: ojvExtensionId, origin: appOrigin }, manualReady)
    const succeeded = scenario === 'connected' || scenario === 'desktop'
    if (succeeded) await expect(request).resolves.toEqual({ outcome: 'acknowledged' })
    else if (scenario === 'revoked') await expect(request).rejects.toMatchObject({ code: 'pair' })
    else if (desktop) await expect(request).resolves.toEqual({ outcome: 'uncertain' })
    else await expect(request).rejects.toMatchObject({ code: 'extension' })
    expect(await portalOutcome).toBe(succeeded)
    expect(finalClick).toHaveBeenCalledTimes(succeeded ? 1 : 0)
    expect(manualReady).toHaveBeenCalledTimes(scenario === 'connected' ? 1 : 0)
    expect(clickNative).toHaveBeenCalledTimes(scenario === 'desktop' ? 1 : 0)
    if (scenario === 'desktop') {
      expect(clickNative).toHaveBeenCalledWith('cl.notificaia.retiro_pilot', { nonce, expiresAt: expect.any(String) })
      expect(activate.mock.calls).toEqual([[pair.ojvTab, { active: true }], [pair.appTab, { active: true }]])
    }
    if (!desktop) expect(readTab.mock.calls.every(([id]) => id === pair.ojvTab)).toBe(true)
    expect(sendFromApp).not.toHaveBeenCalled()
  },
)
