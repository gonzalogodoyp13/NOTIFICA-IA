import { appOrigin, browserAction, browserBridge, browserCompetencia, ojvIntakePath, ojvOrigin } from '../../lib/ojv/browser-protocol'
import { ojvProfile } from '../../lib/ojv/competencia'

const pairLifetime = 10 * 60_000
const pairKey = 'ojvPair'
const pendingKey = 'ojvPending'
const allowedAppOrigin = typeof __OJV_BUILD_ORIGIN__ === 'string' ? __OJV_BUILD_ORIGIN__ : appOrigin

function isAppUrl(value) {
  if (!value) return false
  const url = new URL(value)
  return url.origin === allowedAppOrigin && (url.pathname === ojvIntakePath || /^\/roles\/[A-Za-z0-9_-]+\/?$/.test(url.pathname))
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

const notPaired = () => denied('pair', 'Vincula tu pestaña de OJV desde el icono de la extensión.')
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
  if (!pending || pending.expiresAt < Date.now()) return
  const state = await talkToPortal(tab.id, { action: { action: 'status' } })
  if (!state?.ok) {
    await chrome.action.setBadgeText({ tabId: tab.id, text: '!' })
    return
  }
  await chrome.storage.session.set({ [pairKey]: { appTab: pending.appTab, ojvTab: tab.id, id: crypto.randomUUID() } })
  await chrome.storage.session.remove(pendingKey)
  await chrome.action.setBadgeText({ tabId: tab.id, text: 'OK' })
})

async function dispatch(action, sender) {
  const appTab = sender.tab.id
  const { [pairKey]: pair, [pendingKey]: pending } = await chrome.storage.session.get([pairKey, pendingKey])
  if (action.action === 'prepare') {
    await chrome.storage.session.set({ [pendingKey]: { appTab, expiresAt: Date.now() + pairLifetime } })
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
  if (!pair || pair.appTab !== appTab) return notPaired()
  const client = `${pair.id}:${new URL(sender.url).pathname}`
  const response = await talkToPortal(pair.ojvTab, { action, client })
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

chrome.runtime.onMessageExternal.addListener((message, sender, respond) => {
  if (sender.id || sender.origin !== allowedAppOrigin || sender.frameId !== 0 || sender.tab?.id === undefined ||
      !isAppUrl(sender.url) || message?.bridge !== browserBridge) return
  const parsed = browserAction.safeParse(message.action)
  if (!parsed.success) return
  if (parsed.data.action === 'readPdf' && new URL(sender.url).pathname !== ojvIntakePath) return
  dispatch(parsed.data, sender).then(respond, () => respond(denied('extension', 'No se pudo conectar con la pestaña OJV.')))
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
