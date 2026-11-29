import { maxPdfCharacters, maxPdfPages, type PdfPage } from './autofill'

export async function readOjvPdfText(encoded: string, signal: AbortSignal): Promise<PdfPage[]> {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
  signal.throwIfAborted()
  GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
  const data = Uint8Array.from(atob(encoded), character => character.charCodeAt(0))
  const document = getDocument({ data, useWasm: false, useSystemFonts: false, disableFontFace: true })
  const abort = () => { void document.destroy().catch(() => undefined) }
  signal.addEventListener('abort', abort, { once: true })
  try {
    const pdf = await document.promise
    if (pdf.numPages > maxPdfPages) {
      throw new Error('El PDF supera el límite de 80 páginas para el relleno automático.')
    }
    const pages: PdfPage[] = []
    let length = 0
    for (let page = 1; page <= pdf.numPages; page += 1) {
      signal.throwIfAborted()
      const pdfPage = await pdf.getPage(page)
      const content = await pdfPage.getTextContent()
      const text = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim()
      pdfPage.cleanup()
      if (text) pages.push({ page, text })
      length += text.length
      if (length > maxPdfCharacters) throw new Error('El PDF contiene demasiado texto para el relleno automático.')
    }
    if (!pages.length) throw new Error('El PDF no contiene texto seleccionable. Prueba con otro folio o completa el formulario manualmente.')
    return pages
  } finally {
    signal.removeEventListener('abort', abort)
    if (!signal.aborted) await document.destroy()
  }
}
