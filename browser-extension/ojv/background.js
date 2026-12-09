import { workspacePath, appOrigin, browserAction, browserBridge, browserCompetencia, ojvIntakePath, ojvOrigin, productionAppOrigin, retiroDispatchActions, retiroPortName } from '../../lib/ojv/browser-protocol'
import { ojvProfile } from '../../lib/ojv/competencia'

const pairLifetime = 10 * 60_000
const pairKey = 'ojvPair'
const pendingKey = 'ojvPending'
const allowedAppOrigin = typeof __OJV_BUILD_ORIGIN__ === 'string' ? __OJV_BUILD_ORIGIN__ : appOrigin
const activeRetiro = new Map()
const desktopRetiro = typeof __OJV_NATIVE_CONFIRM_ENABLED__ !== 'undefined' && __OJV_NATIVE_CONFIRM_ENABLED__
const productionRetiro = desktopRetiro && allowedAppOrigin === productionAppOrigin
const desktopHost = allowedAppOrigin === productionAppOrigin
  ? 'cl.notificaia.retiro_production_pilot'
  : 'cl.notificaia.retiro_pilot'

function isAppUrl(value) {
  if (!value) return false
  const url = new URL(value)
  return url.origin === allowedAppOrigin && (url.pathname === workspacePath || url.pathname === ojvIntakePath || /^\/roles\/[A-Za-z0-9_-]+\/?$/.test(url.pathname))
}

function isOJVUrl(value) {
  if (!value) return false
  const url = new URL(value)
  return url.origin === ojvOrigin && (url.pathname === '/' ||
    url.pathname === '/indexN.php' || url.pathname.startsWith('/home/'))
}

function denied(code, message) {
  return { ok: false, code, message }
}

const notPaired = () => denied('pair', 'Primero pulsa Vincular pestaña aquí. Luego pulsa el icono de la extensión en tu sesión OJV abierta y vuelve a esta misma pestaña para comprobar la conexión.')
const noPortal = () => denied('portal', 'Abre la pestaña de OJV y pulsa el icono de la extensión para volver a vincularla.')

async function talkToPortal(tabId, message) {
  const send = () => chrome.tabs.sendMessage(tabId, { bridge: browserBridge, ...message }, { frameId: 0 })
  try {
    const response = await send()
    if (response) return response
  } catch {
    // The OJV tab may still be open after an extension update or receiver loss.
  }
  if (message.action.action !== 'status') return noPortal()

  try {
    const tab = await chrome.tabs.get(tabId)
    if (!isOJVUrl(tab.url)) return noPortal()
    await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ['portal.js'] })
    return (await send()) ?? noPortal()
  } catch {
    return noPortal()
  }
}

chrome.action.onClicked.addListener(async tab => {
  if (!isOJVUrl(tab.url) || tab.id === undefined) return
  const { [pendingKey]: pending } = await chrome.storage.session.get(pendingKey)
  if (!pending || !(pending.expiresAt > Date.now())) {
    const pair = (await chrome.storage.session.get(pairKey))[pairKey]
    const linked = pair?.ojvTab === tab.id && pair.expiresAt > Date.now()
    await chrome.action.setBadgeText({ tabId: tab.id, text: linked ? 'OK' : '1' })
    await chrome.action.setTitle?.({ tabId: tab.id, title: linked ? 'Pestaña vinculada' : 'Paso 1 · En Notifica IA pulsa Vincular pestaña. Después vuelve aquí y pulsa este icono.' })
    return
  }
  const state = await talkToPortal(tab.id, { action: { action: 'status' } })
  if (!state?.ok || pending.expiresAt <= Date.now() || (await chrome.storage.session.get(pendingKey))[pendingKey]?.nonce !== pending.nonce) {
    await chrome.action.setBadgeText({ tabId: tab.id, text: '!' })
    return
  }
  await chrome.storage.session.set({ [pairKey]: { appTab: pending.appTab, ojvTab: tab.id, expiresAt: Date.now() + pairLifetime, id: crypto.randomUUID() } })
  await chrome.storage.session.remove(pendingKey)
  await chrome.action.setBadgeText({ tabId: tab.id, text: 'OK' })
  await chrome.action.setTitle?.({ tabId: tab.id, title: 'Pestaña vinculada · Comprueba la conexión en Notifica IA' })
})

async function dispatch(action, sender, page) {
  const appTab = sender.tab.id
  const { [pairKey]: pair, [pendingKey]: pending } = await chrome.storage.session.get([pairKey, pendingKey])
  if (action.action === 'prepare') {
    await chrome.storage.session.set({ [pendingKey]: { appTab, nonce: crypto.randomUUID(), expiresAt: Date.now() + pairLifetime } })
    return { ok: true, value: null }
  }
  if (action.action === 'disconnect') {
    if (pending?.appTab === appTab) await chrome.storage.session.remove(pendingKey)
    if (pair?.appTab === appTab) {
      await chrome.storage.session.remove(pairKey)
      await talkToPortal(pair.ojvTab, { action, client: pair.id })
      await chrome.action.setBadgeText({ tabId: pair.ojvTab, text: '' }).catch(() => undefined)
    }
    return { ok: true, value: null }
  }
  if (!pair || pair.appTab !== appTab || !(pair.expiresAt > Date.now())) return notPaired()
  const tab = await chrome.tabs.get(pair.ojvTab).catch(() => null)
  if (!isOJVUrl(tab?.url)) return noPortal()
  if (action.action === 'capabilities') {
    const status = await talkToPortal(pair.ojvTab, { action: { action: 'status' } })
    if (status?.ok !== true || status.value !== null) return noPortal()
    return { ok: true, value: { protocol: 1, retiro: false, devolucion: false, writes: false } }
  }
  const client = `${pair.id}:${new URL(sender.url).pathname}`
  if (page) {
    if (activeRetiro.has(pair.id)) return notPaired()
    activeRetiro.set(pair.id, { appTab, client, page })
  }
  let response
  try {
    response = await talkToPortal(pair.ojvTab, { action, client })
  } finally {
    if (page) {
      const active = activeRetiro.get(pair.id)
      activeRetiro.delete(pair.id)
      if (active?.activated) await returnToApp(pair).catch(() => undefined)
    }
  }
  if (['pilot', 'pilotStatus', 'receptorProof', ...retiroDispatchActions].includes(action.action)) {
    const current = (await chrome.storage.session.get(pairKey))[pairKey]
    if (current?.id !== pair.id || !(current.expiresAt > Date.now())) return notPaired()
  }
  if (['receptorProof', ...retiroDispatchActions].includes(action.action) && !isOJVUrl((await chrome.tabs.get(pair.ojvTab).catch(() => null))?.url)) {
    return noPortal()
  }
  if (desktopRetiro && action.action === 'pilotStatus' && response.ok && response.value.retiroDesktop) {
    const host = await chrome.runtime.sendNativeMessage(desktopHost, { probe: '1' }).catch(() => null)
    return { ...response, value: { ...response.value, retiroDesktop: host?.result === 'ready' } }
  }
  if (!response.ok || action.action !== 'pdf') return response

  // The OJV content script chooses the document type and returns only an internal handle.
  const { competencia, document, token } = response.value ?? {}
  const profile = browserCompetencia.safeParse(competencia)
  if (!profile.success || !['folio', 'demanda'].includes(document) || typeof token !== 'string' || !/^[A-Za-z0-9._~-]{1,4096}$/.test(token)) {
    return denied('document', 'El documento OJV ya no está disponible.')
  }
  const endpoint = document === 'folio' ? 'docuS.php' : 'docu.php'
  const key = document === 'folio' ? 'dtaDoc' : 'valorEncTxtDmda'
  const url = new URL(ojvProfile(profile.data).documentsPath + endpoint, ojvOrigin)
  url.searchParams.set(key, token)
  await chrome.tabs.create({ url: url.href, openerTabId: appTab })
  return { ok: true, value: null }
}

function validAppSender(sender) {
  return sender && !sender.id && sender.origin === allowedAppOrigin && sender.frameId === 0 &&
    Number.isInteger(sender.tab?.id) && sender.tab.id >= 0 && URL.canParse(sender.url) && isAppUrl(sender.url)
}

async function returnToApp(pair) {
  const court = await chrome.tabs.get(pair.ojvTab)
  if (!court.active || !(await chrome.windows.get(court.windowId)).focused) return
  const app = await chrome.tabs.get(pair.appTab)
  await chrome.tabs.update(pair.appTab, { active: true })
  if (app.windowId !== court.windowId) await chrome.windows.update(app.windowId, { focused: true })
}

async function clickDesktopConfirmation(pair, active, message) {
  const nonce = message.nativeRetiroNonce
  const deadline = message.desktopDeadline
  if (!desktopRetiro || active.nativeRequested || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(nonce) ||
    !Number.isSafeInteger(deadline) || deadline <= Date.now() || deadline > Date.now() + 10000) return false
  active.nativeRequested = true
  const app = await chrome.tabs.get(pair.appTab)
  const court = await chrome.tabs.get(pair.ojvTab)
  if (!app.active || !(await chrome.windows.get(app.windowId)).focused || !isOJVUrl(court.url)) return false
  await chrome.tabs.update(pair.ojvTab, { active: true })
  active.activated = true
  if (app.windowId !== court.windowId) await chrome.windows.update(court.windowId, { focused: true })
  if (!await active.page.verify(false)) return false
  const current = (await chrome.storage.session.get(pairKey))[pairKey]
  if (!active.page.isConnected() || current?.id !== pair.id || current.expiresAt <= Date.now() ||
    deadline <= Date.now() || !isOJVUrl((await chrome.tabs.get(pair.ojvTab)).url)) return false
  const answer = await chrome.runtime.sendNativeMessage(desktopHost, { nonce, expiresAt: String(deadline) })
  return answer?.result === 'clicked'
}

chrome.runtime.onMessageExternal.addListener((message, sender, respond) => {
  if (!validAppSender(sender) || message?.bridge !== browserBridge || Object.keys(message).length !== 2) return
  const parsed = browserAction.safeParse(message.action)
  if (!parsed.success || parsed.data.action === 'retirarAssist') return
  const path = new URL(sender.url).pathname
  if (path === workspacePath && !['prepare', 'status', 'disconnect', 'capabilities', 'pilot', 'pilotStatus', 'receptorProof', ...retiroDispatchActions].includes(parsed.data.action)) return
  if (path === ojvIntakePath && ['pilot', 'pilotStatus', 'receptorProof', ...retiroDispatchActions].includes(parsed.data.action)) return
  if (productionRetiro && path !== workspacePath && ['receptorProof', ...retiroDispatchActions].includes(parsed.data.action)) return
  if (parsed.data.action === 'readPdf' && path !== ojvIntakePath) return
  dispatch(parsed.data, sender).then(respond, () => respond(denied('extension', 'No se pudo conectar con la pestaña OJV.')))
  return true
})

chrome.runtime.onConnectExternal?.addListener(port => {
  const { sender } = port
  if (port.name !== retiroPortName || !validAppSender(sender)) {
    port.disconnect()
    return
  }
  const path = new URL(sender.url).pathname
  if (path === ojvIntakePath || (productionRetiro && path !== workspacePath)) {
    port.disconnect()
    return
  }
  let started = false
  let connected = true
  let probe
  port.onDisconnect.addListener(() => {
    connected = false
    probe?.finish(false)
  })
  function verifyPage(awaitingConfirmation) {
    if (!connected || probe) return Promise.resolve(false)
    return new Promise(resolve => {
      const nonce = crypto.randomUUID()
      const timer = setTimeout(() => finish(false), 5000)
      function finish(alive) {
        clearTimeout(timer)
        probe = undefined
        resolve(alive)
      }
      probe = { nonce, finish }
      try { port.postMessage({ probe: nonce, awaitingConfirmation }) } catch { finish(false) }
    })
  }
  port.onMessage.addListener(message => {
    if (!connected) return
    if (started) {
      if (probe && message?.echo === probe.nonce) probe.finish(true)
      return
    }
    const parsed = browserAction.safeParse(message?.action)
    if (!parsed.success || parsed.data.action !== 'retirarAssist') {
      port.disconnect()
      return
    }
    started = true
    dispatch(parsed.data, sender, { verify: verifyPage, isConnected: () => connected }).catch(() => noPortal()).then(reply => {
      if (!connected) return
      try { port.postMessage({ reply }) } catch { /* The page disconnected while OJV was responding. */ }
    })
  })
})

chrome.runtime.onMessage?.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id) ||
    !URL.canParse(sender.url || '') || !isOJVUrl(sender.url) || message?.bridge !== browserBridge ||
    typeof message.verifyRetiroPair !== 'string') return
  async function paired() {
    const pair = (await chrome.storage.session.get(pairKey))[pairKey]
    if (!pair || pair.ojvTab !== sender.tab.id || pair.expiresAt <= Date.now()) return false
    const active = activeRetiro.get(pair.id)
    if (!active || active.appTab !== pair.appTab || active.client !== message.verifyRetiroPair ||
      !await active.page.verify(message.awaitingConfirmation === true)) return false
    const current = (await chrome.storage.session.get(pairKey))[pairKey]
    if (!active.page.isConnected() || activeRetiro.get(pair.id) !== active || current?.id !== pair.id ||
      current.appTab !== pair.appTab || current.ojvTab !== sender.tab.id || current.expiresAt <= Date.now()) return false
    if (typeof message.nativeRetiroNonce === 'string') return clickDesktopConfirmation(pair, active, message)
    return true
  }
  paired().then(respond, () => respond(false))
  return true
})

chrome.tabs.onRemoved.addListener(async tabId => {
  const { [pairKey]: pair, [pendingKey]: pending } = await chrome.storage.session.get([pairKey, pendingKey])
  if (pending?.appTab === tabId) await chrome.storage.session.remove(pendingKey)
  if (pair && (pair.appTab === tabId || pair.ojvTab === tabId)) {
    await chrome.storage.session.remove(pairKey)
    if (pair.appTab === tabId) {
      await talkToPortal(pair.ojvTab, { action: { action: 'disconnect' }, client: pair.id })
      await chrome.action.setBadgeText({ tabId: pair.ojvTab, text: '' }).catch(() => undefined)
    }
  }
})
