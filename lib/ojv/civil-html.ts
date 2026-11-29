import { DomUtils, parseDocument } from 'htmlparser2'
import { ojvProfile, parseOjvCaseNumber, type OjvCompetencia } from './competencia'

type ChildNode = ReturnType<typeof parseDocument>['children'][number]
type Element = ReturnType<typeof DomUtils.findAll>[number]

const ojvOrigin = 'https://oficinajudicialvirtual.pjud.cl'
const handlePattern = /^[A-Za-z0-9._~-]{1,4096}$/

function elements(nodes: ChildNode[], name: string) {
  return DomUtils.findAll(node => node.name === name, nodes)
}

function text(node: ChildNode) {
  return DomUtils.textContent(node).replace(/\s+/g, ' ').trim()
}

function label(node: ChildNode) {
  return text(node).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\.$/, '')
}

function cells(row: Element) {
  return row.children.filter((child): child is Element =>
    DomUtils.isTag(child) && (child.name === 'td' || child.name === 'th'))
}

function rows(table: Element) {
  const sections = new Set(['thead', 'tbody', 'tfoot'])
  return table.children.flatMap(child => {
    if (!DomUtils.isTag(child)) return []
    if (child.name === 'tr') return [child]
    if (!sections.has(child.name)) return []
    return child.children.filter((row): row is Element => DomUtils.isTag(row) && row.name === 'tr')
  })
}

function documentHandle(nodes: ChildNode[], path: string, field: string) {
  function matches(action: string) {
    try {
      const url = new URL(action, ojvOrigin)
      if (url.origin === ojvOrigin && !url.username && !url.password && url.pathname === path) return url
    } catch {
      return undefined
    }
  }
  for (const form of elements(nodes, 'form')) {
    const method = form.attribs.method?.trim().toLowerCase() || 'get'
    const action = form.attribs.action
    if (!action || method !== 'get') continue
    if (!matches(action)) continue
    const input = elements(form.children, 'input').find(node => node.attribs.name === field)
    const value = input?.attribs.value
    if (value && handlePattern.test(value)) return value
  }
  for (const link of elements(nodes, 'a')) {
    if (!link.attribs.href) continue
    const tokens = matches(link.attribs.href)?.searchParams.getAll(field)
    if (tokens?.length === 1 && handlePattern.test(tokens[0])) return tokens[0]
  }
  return null
}

export function readOjvSearchHtml(html: string, expectedRol: string, competencia: OjvCompetencia) {
  const dom = parseDocument(html)
  const { detailHandler } = ojvProfile(competencia)
  const roleLabels = ['rit', 'rol', 'rol ingreso', 'rol de ingreso']
  const triggerPattern = new RegExp(`\\b${detailHandler}\\s*\\(`)
  const argumentPattern = new RegExp(`^\\s*(?:return\\s+)?${detailHandler}\\s*\\(\\s*(['"])([A-Za-z0-9._~-]{1,4096})\\1\\s*[,)]`)
  const triggers = DomUtils.findAll(node => triggerPattern.test(node.attribs.onclick ?? ''), dom.children)
  const candidates = triggers.map(trigger => {
    const handler = trigger.attribs.onclick
    // Read the first quoted argument without evaluating page JavaScript.
    const id = argumentPattern.exec(handler)?.[2]
    if (!id) throw new Error('Formato de apertura de causa OJV desconocido')
    let row = trigger.parent
    while (row && (!DomUtils.isTag(row) || row.name !== 'tr')) row = row.parent
    const caseRow = row && DomUtils.isTag(row) ? row : null
    const caseCells = caseRow ? cells(caseRow) : []
    let table = caseRow?.parent
    while (table && (!DomUtils.isTag(table) || table.name !== 'table')) table = table.parent
    const header = table && DomUtils.isTag(table) ? rows(table).find(item =>
      cells(item).some(cell => ['caratulado', 'caratula', ...roleLabels].includes(label(cell)))) : undefined
    const headers = header ? cells(header).map(label) : []
    const index = headers.findIndex(value => ['caratulado', 'caratula'].includes(value))
    const roleIndex = headers.findIndex(value => roleLabels.includes(value))
    const ref = roleIndex >= 0 && caseCells[roleIndex] ? parseOjvCaseNumber(text(caseCells[roleIndex])) :
      caseCells.flatMap((cell, column) => {
        if (column === index) return []
        const caseNumber = parseOjvCaseNumber(text(cell))
        return caseNumber ? [caseNumber] : []
      })[0]
    return { id, ref, caratula: caseCells[index] ? text(caseCells[index]) : '' }
  })
  const expected = parseOjvCaseNumber(expectedRol)
  const matches = candidates.filter(({ ref }) => ref && expected && ref.rol === expected.rol && ref.year === expected.year &&
    (!ref.book || !expected.book || ref.book === expected.book ||
      (competencia === 'Corte Apelaciones' && /^\d+$/.test(expected.book) && /\p{L}/u.test(ref.book))))
  const fallback = competencia === 'Civil' && candidates.length === 1 && !candidates[0].ref
  const match = matches.length === 1 ? matches[0] : fallback ? candidates[0] : null
  if (match) return { id: match.id, caratula: match.caratula }
  if (candidates.length) throw new Error('La búsqueda OJV no identificó una causa única para el ROL solicitado')
  if (/^(?:no\s+(?:se\s+)?(?:encontraron|encontró|existen)\s+(?:causas|resultados|registros)|sin resultados)[.!]?$/i.test(text(dom))) {
    return null
  }
  throw new Error('Formato de resultados OJV desconocido')
}

export function readOjvDetailHtml(html: string, requestedCuaderno: string | undefined, competencia: OjvCompetencia) {
  const dom = parseDocument(html)
  const { documentsPath } = ojvProfile(competencia)
  const select = DomUtils.findOne(node => node.name === 'select' && node.attribs.id === 'selCuaderno', dom.children)
  if (!select && competencia === 'Civil') throw new Error('No se encontró el selector de cuadernos OJV')
  const options = elements(select?.children ?? [], 'option')
    .filter(option => handlePattern.test(option.attribs.value ?? ''))
  const current = options.find(option => option.attribs.value === requestedCuaderno) ??
    options.find(option => 'selected' in option.attribs) ?? options[0]
  if (select && !current) throw new Error('No se encontró el cuaderno activo en OJV')

  const documentLabel = (cell: ChildNode) => ['doc', 'documento'].includes(label(cell))
  const requiresFolio = competencia !== 'Cobranza'

  const historyTables = elements(dom.children, 'table').flatMap(table => {
    const tableRows = rows(table)
    const header = tableRows.find(row =>
      cells(row).some(documentLabel) && (!requiresFolio || cells(row).some(cell => label(cell) === 'folio')))
    return header ? [{ header, tableRows }] : []
  })
  const cobranzaHistory = !requiresFolio
    ? historyTables.find(({ header }) => cells(header).some(cell => label(cell) === 'tramite'))
    : undefined
  const folioTable = cobranzaHistory ?? historyTables[0]
  if (!folioTable) throw new Error('No se encontró la tabla de folios OJV')
  const { header, tableRows } = folioTable
  const headers = cells(header).map(label)
  const folioColumn = headers.indexOf('folio')
  const procedureColumn = headers.indexOf('tramite')
  const descriptionColumn = headers.findIndex(value => /^desc(?:ripcion)?\.?\s+(?:del?\s+)?tramite$/.test(value))
  const dateColumn = headers.findIndex(value => /^fec(?:ha)?\.?\s+(?:del?\s+)?tramite$/.test(value))
  const documentColumn = cells(header).findIndex(documentLabel)
  const folios = tableRows.slice(tableRows.indexOf(header) + 1).flatMap(row => {
    const columns = cells(row)
    const number = columns[folioColumn] && text(columns[folioColumn])
    const numero = number && /^\d+$/.test(number) && Number.isSafeInteger(Number(number)) && Number(number) > 0
      ? Number(number) : null
    if (requiresFolio && numero === null) return []
    const pdfCell = columns[documentColumn]
    const folio = {
      numero,
      tramite: columns[procedureColumn] ? text(columns[procedureColumn]) : '',
      descripcionTramite: columns[descriptionColumn] ? text(columns[descriptionColumn]) : '',
      fechaTramite: columns[dateColumn] ? text(columns[dateColumn]) : '',
      documentId: pdfCell ? documentHandle(pdfCell.children, documentsPath + 'docuS.php', 'dtaDoc') : null,
    }
    const hasHistory = columns.length === headers.length &&
      (folio.tramite || folio.descripcionTramite || folio.fechaTramite)
    return numero !== null || folio.documentId || hasHistory ? [folio] : []
  })

  return {
    selectedCuaderno: current?.attribs.value ?? requestedCuaderno ?? '',
    cuadernos: options.map(option => ({ id: option.attribs.value, nombre: text(option) })),
    folios,
    demanda: documentHandle(dom.children, documentsPath + 'docu.php', 'valorEncTxtDmda'),
  }
}

export const readCivilSearchHtml = (html: string, expectedRol: string) => readOjvSearchHtml(html, expectedRol, 'Civil')
export const readCivilDetailHtml = (html: string, requestedCuaderno?: string) => readOjvDetailHtml(html, requestedCuaderno, 'Civil')
