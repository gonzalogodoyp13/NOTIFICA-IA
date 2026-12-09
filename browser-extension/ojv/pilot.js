import { pilotResult } from '../../lib/ojv/pilot'
import { browserBridge } from '../../lib/ojv/browser-protocol'
import { createRetiroDispatch, retiroDesktopMode, retiroDispatchSupported } from './retiro-portal'

const uuid = () => crypto.randomUUID()
const all = (root, selector) => Array.from(root.querySelectorAll(selector))
const visible = node => !!node?.getClientRects().length && getComputedStyle(node).visibility !== 'hidden'
const clean = value => (value || '').replace(/\s+/g, ' ').trim()
const label = node => clean(node?.innerText || node?.textContent)
const norm = value => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const fail = (message = 'La vista OJV cambió o no está disponible. Comprueba la pestaña y vuelve a consultar.') => {
  throw Object.assign(new Error(message), { code: 'pilot' })
}
const field = id => document.getElementById(id) || fail()
const options = select => Array.from(select?.options || []).filter(o => !o.disabled && o.value && !/^(sel\.\.\.|seleccionar|sin seleccionar)/i.test(label(o)))
const catalog = select => options(select).filter(o => /^[1-9]\d*$/.test(o.value)).map(o => ({ id:o.value, label:label(o) }))
const choices = select => options(select).map(o => ({ id:uuid(), label:label(o) }))
const tables = root => all(root,'table').filter(visible)
const cells = row => Array.from(row.cells)
const signature = node => [node.getAttribute('onclick'), node.getAttribute('href'), label(node.closest('tr') || node)].join('|')
let refs = new Map()
let owner
let busy = false
let reviewedCase
function remember(op,node,extra = {}) {
  const id = uuid()
  refs.set(id,{ op,node,signature:signature(node),...extra })
  return id
}
function choose(select,value) {
  if (!Array.from(select.options).some(o => o.value === value && !o.disabled)) fail()
  if (select.value === value) return
  select.value = value
  select.dispatchEvent(new Event('change',{ bubbles:true }))
}
function input(id,value) {
  const el = field(id)
  if (el.tagName !== 'INPUT' || el.type === 'file') fail()
  el.value = value
  el.dispatchEvent(new Event('change',{ bubbles:true }))
  if (el.value !== value) fail('Revisa el formato de fecha o rol en OJV.')
}
// Require a fresh relevant DOM change before accepting results, even for identical rows.
async function changed(trigger, ready, relevant = () => true) {
  let last = 0
  const observer = new MutationObserver(ms => { if (ms.some(relevant)) last = Date.now() })
  observer.observe(document.body,{ childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['class','style'] })
  try {
    trigger()
    const end = Date.now()+11000
    while (Date.now()<end) {
      await new Promise(resolve => setTimeout(resolve,100))
      if (last && Date.now()-last >= 300 && ready()) return
    }
    fail('OJV no confirmó la actualización. Revisa avisos o filtros en la pestaña y repite la consulta.')
  } finally { observer.disconnect() }
}
const tableChange = m => m.type !== 'attributes' && (m.target.parentElement?.closest('table') ||
  m.target.closest?.('table') || [...m.addedNodes,...m.removedNodes].some(n => n.matches?.('table,tr,tbody') || n.querySelector?.('table')))
async function filters(screen,court) {
  const suffix = screen === 'retiro' ? 'Ret' : 'Nvl1'
  const matter = document.getElementById('competencia'+suffix)
  if (!visible(matter)) fail('Abre Receptor → '+(screen === 'retiro' ? 'Retiro' : 'Devolución')+' de Actuación y despliega Filtros en la pestaña vinculada.')
  if (!options(matter).some(o => o.value === '5' && norm(label(o)) === 'civil')) fail()
  const courts = field('corte'+suffix)
  const tribunals = field('tribunal'+suffix)
  const update = (el,value) => changed(() => choose(el,value),()=>catalog(tribunals).length>0,
    m => tribunals.contains(m.target))
  const switched = matter.value !== '5'
  choose(matter,'5')
  if (court) {
    if (courts.value !== court) await update(courts,court)
    else if (switched || !catalog(tribunals).length) await changed(
      () => courts.dispatchEvent(new Event('change',{bubbles:true})),()=>catalog(tribunals).length>0,m=>tribunals.contains(m.target))
  }
  return { kind:'catalog', courts:catalog(courts), tribunals:court ? catalog(tribunals) : [] }
}
function historyGroups() {
  const groups = []
  for (const table of all(document,'#infoCausa > table').filter(visible)) {
    const receptor = table.previousElementSibling
    const date = receptor?.previousElementSibling
    const value = node => clean(node?.querySelector('input[type=text]')?.value)
    const lines = [`Fecha · ${value(date) || 'Sin informar'}`, `Receptor · ${value(receptor) || 'Sin informar'}`]
    for (const row of table.rows) {
      if (visible(row) && row.querySelector('td')) lines.push(cells(row).map(label).join(' · '))
    }
    groups.push(lines.join('\n'))
  }
  return groups
}
const gridRows = grid => all(grid,'.jsgrid-grid-body tr').filter(visible)
function caseData() {
  refs.clear()
  const select = field('cuadernoCausaRet')
  const books = options(select).map(o => ({ id:remember('book',select,{value:o.value}), label:label(o), selected:o.selected }))
  const selected = books.find(b=>b.selected)?.id || fail()
  const grid = field('gridRet')
  // jsGrid keeps its shared editor catalogue in hidden header templates.
  // Only reuse it when every template agrees. Never activate a portal editor.
  const templates = all(grid,'.jsgrid-grid-header td:nth-child(2) select')
  const catalogue = node => JSON.stringify(options(node).map(o=>[o.value,label(o)]))
  const shared = templates.length && templates.every(t=>catalogue(t)===catalogue(templates[0])) ? templates[0] : null
  const parties = []
  for (const row of gridRows(grid)) {
    const [party,action] = cells(row)
    if (!party || !action || !label(party)) continue
    const editor = action.querySelector('select') || (row.querySelector('[title="Editar"]') ? shared : null)
    parties.push({id:uuid(),name:label(party),choices:choices(editor)})
  }
  const expand = all(document,'a,button').find(n=>visible(n) && norm(label(n))==='ver retiros')
  const warning = /existe un retiro activo/i.test(document.body.innerText) ? 'Existe un retiro activo para esta causa.' : ''
  const history = historyGroups()
  const result = {kind:'case',rit:field('ritCausaRet').value,ruc:field('rucCausaRet').value,court:field('tribunalCauRet').value,
    caption:field('caratuladoCausaRet').value,opened:field('fechaRetiroCausaRet').value,
    books:books.map(({id,label})=>({id,label})),selected,parties,warning,history,expand:expand && !history.length ? remember('history',expand) : null}
  reviewedCase = { result, bookValue: select.value }
  return result
}

function assertRetiroTarget(snapshot, ruc, bookValue) {
  const book = field('cuadernoCausaRet')
  if (field('competenciaRet').value !== '5' || field('corteRet').value !== snapshot.corteId ||
    field('tribunalRet').value !== snapshot.tribunalId || field('ritCausaRet').value !== snapshot.rit ||
    field('rucCausaRet').value !== ruc || field('tribunalCauRet').value !== snapshot.court ||
    field('fechaRetiroCausaRet').value !== snapshot.portalDate || book.value !== bookValue ||
    label(book.selectedOptions[0]) !== snapshot.book) fail('La causa o el cuaderno OJV cambiaron desde la revisión.')
}

async function openReceptorScreen(text, ready) {
  const links = () => all(document, 'a').filter(node => visible(node) && label(node) === text)
  if (!links().length) {
    const menu = document.querySelector('a[href="#ReceptorSubmenu"]')
    if (!visible(menu)) fail()
    await changed(() => menu.click(), () => links().length === 1)
  }
  const targets = links()
  if (targets.length !== 1) fail()
  await changed(() => targets[0].click(), ready)
}

async function verifyPendingRetiro({ snapshot, rit }, client, assertPair) {
  await assertPair()
  await openReceptorScreen('Devolución de Actuación', () => visible(document.getElementById('competenciaNvl1')))
  await filters('devolucion')
  const { rows } = await run({ op: 'returns', court: snapshot.corteId, tribunal: snapshot.tribunalId, status: 'Pendientes', query: rit }, client)
  const ritText = [rit.letter, rit.number, rit.year].join('-')
  const day = value => value.replaceAll('/', '-')
  const matches = rows.filter(row => row.rit === ritText && row.book === snapshot.book && row.court === snapshot.court &&
    day(row.opened) === day(snapshot.portalDate))
  if (matches.length !== 1) return false

  await assertPair()
  const detail = await run({ op: 'detail', id: matches[0].id }, client)
  const party = text => norm(text).replace(/^(?:ab\.|ap\.)?(?:dte|ddo)\.?\s*[-–]?\s*/, '')
  return detail.rows.length === snapshot.assignments.length && snapshot.assignments.every(item =>
    detail.rows.filter(row => party(row.party) === party(item.party) && norm(row.action) === norm(item.action)).length === 1,
  )
}

const liveRetiro = createRetiroDispatch({
  changed, gridRows, field, visible, label, choose, fail,
  verifyPending: retiroDesktopMode ? verifyPendingRetiro : undefined,
  clickDesktop: retiroDesktopMode ? async (client, nonce, deadline) => {
    const clicked = await chrome.runtime.sendMessage({
      bridge: browserBridge, verifyRetiroPair: client, nativeRetiroNonce: nonce, desktopDeadline: deadline,
    })
    if (clicked !== true) fail('El asistente de Windows no confirmó el botón Retirar.')
  } : undefined,
  async requirePair(client, awaitingConfirmation = false) {
    const active = await chrome.runtime.sendMessage({ bridge: browserBridge, verifyRetiroPair: client, awaitingConfirmation })
    if (active !== true) fail('La pestaña OJV dejó de estar vinculada.')
  },
  capture(client, snapshot) {
    if (owner !== client || !reviewedCase) fail()
    const { result, bookValue } = reviewedCase
    assertRetiroTarget(snapshot, result.ruc, bookValue)
    for (const item of snapshot.assignments) {
      const party = result.parties.find(party => party.id === item.row)
      if (party?.name !== item.party ||
        result.parties.filter(party => party.name === item.party).length !== 1 ||
        party.choices.filter(option => option.label === item.action).length !== 1) fail()
    }
    const [, letter, number, year] = /^(\w)-(\d+)-(\d{4})(?:-[A-Z])?$/.exec(snapshot.rit) || []
    if (!letter || !number || !year) fail()
    return { snapshot, ruc: result.ruc, bookValue, rit: { letter, number, year } }
  },
  async reopen({ snapshot, ruc, bookValue, rit }, client) {
    await openReceptorScreen('Retiro de Actuación', () => visible(document.getElementById('gridRet')))
    if (!visible(document.getElementById('competenciaRet'))) {
      const filters = all(document, 'a,button,[role="button"]').filter(node => visible(node) && label(node) === 'Filtros')
      if (filters.length !== 1) fail()
      await changed(() => filters[0].click(), () => visible(document.getElementById('competenciaRet')))
    }
    const result = await run({ op:'lookup', court:snapshot.corteId, tribunal:snapshot.tribunalId, rit }, client)
    const books = result.books.filter(item => item.label === snapshot.book)
    if (books.length !== 1) fail()
    if (result.selected !== books[0].id) await run({ op:'book', id:books[0].id }, client)
    return () => assertRetiroTarget(snapshot, ruc, bookValue)
  },
})
export { retiroDesktopMode, retiroDispatchSupported }

export async function dispatchLiveRetiro(request, client) {
  if (busy) fail('Espera a que termine la consulta anterior.')
  busy = true
  try { return await liveRetiro.dispatch(request, client) }
  finally { busy = false }
}
const returnLinks = () => all(document,'a[onclick^="detalleActu("]').filter(visible)
const empty = () => tables(document).some(t=>/^sin registros$/i.test(label(t)))
const listReady = () => returnLinks().length || empty()
const currentPage = () => label(document.querySelector('#gridNvl1 .jsgrid-pager-current-page')) || '1'
function pageLinks() {
  return all(field('gridNvl1'),'.jsgrid-pager a').filter(n=>visible(n) &&
    !n.closest('.jsgrid-pager-nav-inactive-button,.jsgrid-pager-current-page') &&
    /^(\d+|First|Prev|Next|Last|Anterior|Siguiente|Primera|Última|[«»‹›<>]+)$/i.test(label(n)))
}
function listData() {
  refs.clear()
  if (!listReady()) fail()
  const rows = returnLinks().map(link=>{
    const row = link.closest('tr')
    const c = cells(row)
    if (c.length !== 7 || !c[2].contains(link) || norm(label(c[0])) !== 'civil') fail()
    const dateIndex = /^\d{2}[-/]\d{2}[-/]\d{4}$/.test(label(c[4])) ? 4 : 5
    const mobile = row.querySelector('a[onclick^="popUpApp("]')
    const record = {id:remember('detail',link),rit:label(c[2]),court:label(c[1]),book:label(c[3]),opened:label(c[dateIndex]),caption:label(c[9-dateIndex]),mobile:visible(mobile)}
    Object.assign(refs.get(record.id),{ record,page:currentPage(),mobile,mobileSignature:mobile && signature(mobile) })
    return record
  })
  const names = { First:'Primera', Prev:'Anterior', Next:'Siguiente', Last:'Última' }
  const pages = pageLinks().map(n=>({id:remember('page',n),label:names[label(n)] || label(n)}))
  return {kind:'list',rows,pages,page:currentPage()}
}
function detailData(record,page) {
  refs.clear()
  const root = field('gridActFormularioNvl2')
  const values = all(root,'input[type=text],input:not([type])').map(n=>clean(n.value))
  if (!values.includes(record.rit) || !values.includes(record.book)) fail()
  const grid = field('gridActNvl2')
  const rows = gridRows(grid).map(row=>{
    const c = cells(row)
    if (![5,7].includes(c.length)) fail()
    const offset = c.length===7 ? 1 : 0
    const select = offset && c[1].querySelector('select')
    const attachment = c[6] ? all(c[6],'a,span').map(label).filter(x=>/\.pdf\b/i.test(x)).join(' · ') : ''
    return {party:label(c[3+offset]),action:label(c[1+offset]),diligence:label(c[2+offset]),
      outcomes:choices(select),current:label(select?.selectedOptions?.[0]),attachment,
      mobile:!!c[4+offset].querySelector('[onclick^="geoReferenciaModal("]'),document:!!c[0].querySelector('input,a,button,img')}
  })
  if (!rows.length) fail()
  return {kind:'detail',back:remember('back',field('volver'),{page}),record,rows}
}
async function events(ref) {
  if (!visible(ref.mobile) || signature(ref.mobile)!==ref.mobileSignature) fail()
  const modal = () => document.getElementById('modalPopUp')
  if (visible(modal())) fail()
  await changed(()=>ref.mobile.click(),()=>visible(modal()) && tables(modal()).some(t=>/fecha creacion/.test(norm(label(t)))))
  const root = modal()
  try {
    const events = tables(root).flatMap(t=>Array.from(t.rows)).filter(r=>r.querySelector('td') && !/fecha creacion|sin registros/.test(norm(label(r)))).map(row=>{
      const c = cells(row).map(label)
      if (c.length!==5 || !c[2]) fail()
      return {cause:c[0],ruc:c[1],created:c[2],opened:c[3]}
    })
    return {kind:'events',events}
  } finally {
    all(root,'button').find(n=>visible(n) && label(n)==='Cerrar')?.click()
  }
}
async function run(request,client) {
  if (!client) fail()
  if (owner!==client) refs.clear()
  owner=client
  const {op}=request
  if ('id' in request) {
    const ref=refs.get(request.id)
    if (!ref || ref.op!==(op==='mobile'?'detail':op) || !visible(ref.node) || signature(ref.node)!==ref.signature) fail()
    if (op==='mobile') return events(ref)
    if (op==='history') {
      await changed(()=>ref.node.click(),()=>historyGroups().length>0)
      return {kind:'history',groups:historyGroups()}
    }
    refs.clear()
    if (op==='book') {
      await changed(()=>choose(ref.node,ref.value),()=>ref.node.value===ref.value,tableChange)
      return caseData()
    }

    if (op==='detail') {
      await changed(()=>ref.node.click(),()=>visible(document.getElementById('volver')) && visible(document.getElementById('gridActNvl2')))
      return detailData(ref.record,ref.page)
    }
    if (op==='back' && label(ref.node)!=='Volver') fail()
    await changed(()=>ref.node.click(),listReady,tableChange)
    if (op==='back' && currentPage()!==ref.page) {
      const target=pageLinks().find(n=>label(n)===ref.page)
      if (target) await changed(()=>target.click(),()=>listReady() && currentPage()===ref.page,tableChange)
    }
    return listData()
  }
  refs.clear()
  if (op==='catalog') return filters(request.screen,request.court)
  const retiro=op==='lookup'
  const suffix=retiro?'Ret':'Nvl1'
  await filters(retiro?'retiro':'devolucion',request.court)
  choose(field('tribunal'+suffix),request.tribunal)
  const query=retiro?request.rit:request.query
  const byRit='letter' in query
  if (!retiro) {
    const status=field('estActuaNvl1')
    choose(status,Array.from(status.options).find(o=>label(o)===request.status)?.value)
    const date=value=>value.split('-').reverse().join('/')
    input('fechaDesdeConsultaRetiro',byRit?'':date(query.from))
    input('fechaHastaConsultaRetiro',byRit?'':date(query.to))
  }
  if (byRit) choose(field('rol1'+suffix),query.letter)
  input('rol2'+suffix,byRit?query.number:'')
  input('rol3'+suffix,byRit?query.year:'')
  const button=field(retiro?'consultar':byRit?'btnConsultaRit':'btnConsultaFecha')
  if (!visible(button) || !/^consulta(r| por (fecha|rit))$/i.test(label(button))) fail()
  await changed(()=>button.click(),()=>retiro ? field('ritCausaRet').value.toUpperCase().startsWith([query.letter,query.number,query.year].join('-')) : listReady(),tableChange)
  return retiro?caseData():listData()
}
export async function readPilot(request,client) {
  if (busy) fail('Espera a que termine la consulta anterior.')
  busy=true
  liveRetiro.reset()
  if (request.op !== 'history') reviewedCase = undefined
  try { return pilotResult.parse(await run(request,client)) }
  finally { busy=false }
}
