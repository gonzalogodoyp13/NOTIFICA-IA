import { browserAction, browserBridge, ojvOrigin } from '../../lib/ojv/browser-protocol'
import { readOjvDetailHtml, readOjvSearchHtml } from '../../lib/ojv/civil-html'
import { ojvSearchForm } from '../../lib/ojv/civil-search'
import { ojvProfile } from '../../lib/ojv/competencia'
import { DomUtils, parseDocument } from 'htmlparser2'
import { dispatchLiveRetiro, readPilot, retiroDesktopMode, retiroDispatchSupported } from './pilot'
import { readReceptorProfileProof, receptorProfileSupported } from './receptor-profile'

const routes = {
  courts: '/relator/cargaCombos/cargaComboCortes.php',
  tribunals: '/combosJSON/leeTrib.php',
  appealTypes: '/ADIR_871/json/cmbTipos.php',
}
const maximumResponse = 8 * 1024 * 1024
let currentCase

class PortalError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

const expired = () => new PortalError('session', 'La sesión OJV no está disponible. Inicia sesión en OJV y comprueba la conexión.')
const stale = () => new PortalError('case', 'Vuelve a buscar la causa para obtener las referencias vigentes de OJV.')

function documentRowKey({ tramite, descripcionTramite, fechaTramite }) {
  return tramite || descripcionTramite || fechaTramite
    ? JSON.stringify([tramite, descripcionTramite, fechaTramite]) : null
}

function refreshedFolioToken(folios, document) {
  const matching = folios.filter(folio => folio.documentId && folio.numero === document.numero)
  const sameToken = matching.find(folio => folio.documentId === document.token)
  if (sameToken) return sameToken.documentId
  if (document.numero !== null) return matching.length === 1 ? matching[0].documentId : null
  if (!document.rowKey) return null
  const sameRow = matching.filter(folio => documentRowKey(folio) === document.rowKey)
  return sameRow.length === 1 ? sameRow[0].documentId : null
}

function htmlOptions(html) {
  return DomUtils.findAll(node => node.name === 'option', parseDocument(html).children)
    .filter(option => /^[1-9]\d{0,9}$/.test(option.attribs.value ?? ''))
    .map(option => ({ id: option.attribs.value, nombre: DomUtils.textContent(option).trim() }))
}

function hasReceptorMenu() {
  return Array.from(document.querySelectorAll('a, button, [role="menuitem"], [onclick]')).some(node =>
    [node.textContent, node.getAttribute('aria-label'), node.getAttribute('title')].some(value =>
      value?.replace(/\s+/g, ' ').trim().toLowerCase() === 'mi consulta de receptor'))
}

async function readResponse(response) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let length = 0
  let body = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return body + decoder.decode()
      length += value.byteLength
      if (length > maximumResponse) {
        await reader.cancel()
        throw new PortalError('response', 'La respuesta OJV supera el tamaño admitido.')
      }
      body += decoder.decode(value, { stream: true })
    }
  } finally {
    reader.releaseLock()
  }
}

async function post(path, fields) {
  const response = await fetch(new URL(path, ojvOrigin), {
    method: 'POST',
    body: new URLSearchParams(fields),
    credentials: 'same-origin',
    redirect: 'manual',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) {
    await response.body?.cancel()
    throw expired()
  }
  if (!response.ok) {
    await response.body?.cancel()
    if (response.status === 404) {
      throw new PortalError('unavailable', 'OJV no ofrece esta consulta en la sesión de receptor.')
    }
    throw new PortalError('unavailable', 'OJV no pudo completar la consulta. Intenta nuevamente.')
  }
  const body = await readResponse(response)
  if (/^\s*<p>\s*Acceso denegado\s*<\/p>\s*$/i.test(body) ||
      /What code is in the image\?|testing whether you are a human visitor/i.test(body)) throw expired()
  if (/causas de familia son reservadas/i.test(body)) {
    throw new PortalError('access', 'OJV requiere acceso a la causa de familia desde Mis Causas.')
  }
  return body
}

async function readPdf(competencia, document, token) {
  const endpoint = document === 'demanda' ? 'docu.php' : 'docuS.php'
  const key = document === 'demanda' ? 'valorEncTxtDmda' : 'dtaDoc'
  const url = new URL(ojvProfile(competencia).documentsPath + endpoint, ojvOrigin)
  url.searchParams.set(key, token)
  const response = await fetch(url, {
    credentials: 'same-origin', redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(10_000),
  })
  if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) {
    await response.body?.cancel()
    throw expired()
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new PortalError('document', 'OJV no pudo entregar este PDF.')
  }
  if (response.headers.get('content-type')?.includes('text/html')) {
    const body = await readResponse(response)
    if (/Acceso denegado|What code is in the image\?|testing whether you are a human visitor/i.test(body)) throw expired()
    throw new PortalError('document', 'OJV no entregó un PDF para este documento.')
  }
  const reader = response.body.getReader()
  const chunks = []
  let length = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > maximumResponse) {
        await reader.cancel()
        throw new PortalError('document', 'El PDF supera el límite de 8 MB para el relleno automático.')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) {
    const body = new TextDecoder().decode(bytes.subarray(0, 1024))
    if (/Acceso denegado/i.test(body)) throw expired()
    throw new PortalError('document', 'OJV no entregó un PDF para este documento.')
  }
  const binary = []
  for (let start = 0; start < bytes.length; start += 8192) {
    binary.push(String.fromCharCode(...bytes.subarray(start, start + 8192)))
  }
  return btoa(binary.join(''))
}

async function dispatch(action, client) {
  if (action.action === 'disconnect') {
    if (currentCase?.client.startsWith(client + ':')) currentCase = undefined
    return null
  }
  if (!hasReceptorMenu()) throw expired()
  if (action.action === 'status') return null
  if (!client) throw stale()
  if (action.action === 'pilotStatus') return {
    protocol: 2, version: chrome.runtime.getManifest().version, retiro: true, devolucion: true, writes: false,
    ...(receptorProfileSupported ? { receptorCheck: true } : {}),
    ...(retiroDispatchSupported ? (retiroDesktopMode ? { retiroDesktop: true } : { retiroAssisted: true }) : {}),
  }
  if (['retirarStart', 'retirarProof', 'retirarAssist'].includes(action.action)) return dispatchLiveRetiro(action, client)
  if (action.action === 'receptorProof') return readReceptorProfileProof(action.nonce)
  if (action.action === 'pilot') return readPilot(action.request, client)

  switch (action.action) {
    case 'courts': {
      const profile = ojvProfile(action.competencia)
      if (!profile.court) return []
      const html = await post(routes.courts, { codCompetencia: profile.code, cargo: '3' })
      return htmlOptions(html)
    }
    case 'appealTypes': {
      const html = await post(routes.appealTypes, { codCompetencia: '2', codCorte: action.court, codAnho: action.year })
      return htmlOptions(html)
    }
    case 'tribunals': {
      const html = await post(routes.tribunals, {
        codCompetencia: ojvProfile(action.competencia).code, codCorte: action.court, tipoBusqueda: '1',
      })
      const values = JSON.parse(html)
      if (!Array.isArray(values)) throw new PortalError('response', 'OJV devolvió un formato de tribunales desconocido.')
      return values.filter(item => item && /^\d{1,10}$/.test(String(item.COD_TRIBUNAL)) &&
          !/^0+$/.test(String(item.COD_TRIBUNAL)) && typeof item.GLS_TRIBUNAL === 'string')
        .map(item => ({ id: String(item.COD_TRIBUNAL), nombre: item.GLS_TRIBUNAL.trim() }))
    }
    case 'search': {
      const { competencia } = action
      const state = { client, competencia, references: new Map(), documents: new Map() }
      currentCase = state
      const html = await post(ojvProfile(competencia).searchPath, ojvSearchForm(competencia, action))
      const result = readOjvSearchHtml(html, [action.book, action.rol, action.year].filter(Boolean).join('-'), competencia)
      if (state !== currentCase) throw stale()
      if (!result) return null
      const handle = crypto.randomUUID()
      state.references.set(handle, result.id)
      return { handle, caratula: result.caratula }
    }
    case 'detail': {
      const state = currentCase
      const token = state?.client === client && state.references.get(action.handle)
      if (!token) throw stale()
      const parsed = await caseDetail(state, token)
      if (state !== currentCase) throw stale()
      state.detailToken = token
      state.documents.clear()
      const rowKeyCounts = new Map()
      for (const folio of parsed.folios) {
        if (folio.numero !== null || !folio.documentId) continue
        const rowKey = documentRowKey(folio)
        if (rowKey) rowKeyCounts.set(rowKey, (rowKeyCounts.get(rowKey) ?? 0) + 1)
      }
      const documentHandle = (document, token, numero, rowKey) => {
        if (!token) return null
        const handle = crypto.randomUUID()
        state.documents.set(handle, { document, token, numero, rowKey })
        return handle
      }
      const cuadernos = parsed.cuadernos.map(item => {
        const handle = crypto.randomUUID()
        return { handle, nombre: item.nombre, token: item.id }
      })
      state.references = new Map(cuadernos.map(item => [item.handle, item.token]))
      state.references.set(action.handle, token)
      return {
        selectedCuaderno: cuadernos.find(item => item.token === parsed.selectedCuaderno)?.handle ?? null,
        cuadernos: cuadernos.map(({ handle, nombre }) => ({ handle, nombre })),
        demanda: documentHandle('demanda', parsed.demanda),
        folios: parsed.folios.map(({ documentId, ...folio }) => {
          const rowKey = folio.numero === null ? documentRowKey(folio) : null
          return {
            ...folio,
            handle: documentHandle('folio', documentId, folio.numero, rowKeyCounts.get(rowKey) === 1 ? rowKey : null),
          }
        }),
      }
    }
    case 'pdf':
    case 'readPdf': {
      const state = currentCase
      const document = state?.client === client && state.documents.get(action.handle)
      if (!document) throw stale()
      // Recheck that OJV still authorizes the current cuaderno before opening a PDF tab.
      const parsed = await caseDetail(state, state.detailToken)
      if (state !== currentCase || state.documents.get(action.handle) !== document) throw stale()
      const token = document.document === 'demanda' ? parsed.demanda : refreshedFolioToken(parsed.folios, document)
      if (!token) throw new PortalError('document', 'El documento OJV ya no está disponible.')
      if (action.action === 'readPdf') {
        const pdf = await readPdf(state.competencia, document.document, token)
        if (state !== currentCase || state.documents.get(action.handle) !== document) throw stale()
        return pdf
      }
      return { competencia: state.competencia, document: document.document, token }
    }
    default:
      throw stale()
  }
}

async function caseDetail(state, token) {
  const { competencia } = state
  const html = await post(ojvProfile(competencia).detailPath, { dtaCausa: token })
  try {
    return readOjvDetailHtml(html, token, competencia)
  } catch {
    throw new PortalError('format', `El detalle de ${competencia} devuelto por OJV tiene un formato que la extensión no reconoce.`)
  }
}

const listenerKey = Symbol.for(browserBridge)
if (location.origin === ojvOrigin && window.top === window &&
    (!window[listenerKey] || !chrome.runtime.onMessage.hasListener(window[listenerKey]))) {
  const listener = (message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.tab || message?.bridge !== browserBridge) return
    const parsed = browserAction.safeParse(message.action)
    if (!parsed.success) return
    dispatch(parsed.data, message.client).then(
      value => respond({ ok: true, value }),
      error => {
        if (error.code === 'session') currentCase = undefined
        respond({
          ok: false, code: error.code ?? 'response',
          message: error instanceof PortalError || ['pilot', 'receptor'].includes(error.code) ? error.message :
            'No se pudo leer la respuesta de OJV. Comprueba la sesión y vuelve a buscar.',
        })
      },
    )
    return true
  }
  chrome.runtime.onMessage.addListener(listener)
  window[listenerKey] = listener
}
