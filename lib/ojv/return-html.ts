import { DomUtils, parseDocument } from 'htmlparser2'

// Parse only the already isolated Lista de Retiros body. References stay inside
// the adapter. Callers must discard the map whenever the rendered list changes.
export function readReturnRows(html: string, issueHandle: () => string) {
  const root = parseDocument(html)
  const rows = DomUtils.findAll(node => node.name === 'tr', root.children)
  const references = new Map<string, string>()
  if (rows.length === 1 && DomUtils.textContent(rows[0]).trim() === 'Sin Registros') {
    return { rows: [], references }
  }
  if (!rows.length) throw new Error('Missing return list')
  const normalized = rows.map(row => {
    const links = DomUtils.findAll(node => node.name === 'a' && !!node.attribs.onclick, row.children)
      .filter(link => link.attribs.onclick.includes('detalleActu'))
    const match = links.length === 1 && /^\s*detalleActu\(\s*(?:(['"])([\w.~-]{1,4096})\1|(\d{1,32}))\s*\);?\s*$/.exec(links[0].attribs.onclick)
    if (!match) throw new Error('Unsupported return reference')
    const rit = DomUtils.textContent(links[0]).trim()
    const handle = issueHandle()
    if (!rit || !handle || references.has(handle)) throw new Error('Invalid return row')
    references.set(handle, match[2] ?? match[3])
    return { handle, rit }
  })
  return { rows: normalized, references }
}
