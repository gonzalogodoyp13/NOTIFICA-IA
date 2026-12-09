export type DemoReturnRow = {
  id: string
  party: string
  action: string
  outcomes: { id: string; label: string }[]
}

type PdfEvidence = { name: string; size: number; digest: string; source: 'local' | 'archive' }
export type DemoPdf = PdfEvidence & { bytes: Uint8Array<ArrayBuffer>; version?: string }
type Row = DemoReturnRow & { outcome?: string; attachment?: PdfEvidence }
type State = 'pending' | 'closed' | 'eliminated' | 'expired'
type ReviewAction = { action: 'attach'; rowId: string; outcome: string; pdf: DemoPdf } |
  { action: 'close' | 'eliminate' }
export type DemoReview = ReviewAction & { id: string; recordId: string; revision: number }
type Event = { id: string; action: ReviewAction['action']; status: 'verified' | 'uncertain' | 'rejected'; at: string }
type RecordState = { id: string; revision: number; state: State; rows: Row[]; history: Event[]; expiresAt: number }

export const demoPdfLimit = 10 * 1024 * 1024
const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('')

export async function prepareDemoPdf(name: string, input: Uint8Array): Promise<DemoPdf> {
  const bytes = Uint8Array.from(input)
  if (!/\.pdf$/i.test(name) || !bytes.length || bytes.length > demoPdfLimit ||
    new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
    throw new Error('Selecciona un PDF válido de hasta 10 MiB para la simulación.')
  }
  const { PDFDocument } = await import('pdf-lib')
  const document = await PDFDocument.load(bytes).catch(() => null)
  if (!document?.getPageCount()) throw new Error('El PDF está dañado, vacío o protegido.')
  return { name, size: bytes.length, digest: await sha256(bytes), source: 'local', bytes }
}

export function demoArchiveVersion(recordId: string, rowId: string) {
  return `${recordId}/${rowId}/v1`
}

export async function loadDemoArchivePdf(recordId: string, row: DemoReturnRow): Promise<DemoPdf> {
  const { PDFDocument } = await import('pdf-lib')
  const document = await PDFDocument.create({ updateMetadata: false })
  const fixtureDate = new Date('2099-11-19T12:00:00Z')
  document.setCreationDate(fixtureDate)
  document.setModificationDate(fixtureDate)
  const page = document.addPage()
  page.drawText(`Estampo ficticio - ${row.party}`, { x: 60, y: 750, size: 16 })
  page.drawText(demoArchiveVersion(recordId, row.id), { x: 60, y: 720, size: 10 })
  const pdf = await prepareDemoPdf(`estampo-ejemplo-${row.id}.pdf`, await document.save())
  return { ...pdf, source: 'archive', version: demoArchiveVersion(recordId, row.id) }
}

export function createDevolucionDemo(now = Date.now) {
  const records = new Map<string, RecordState>()
  const inFlight = new Set<string>()
  const receiptByRecord = new Map<string, string>()

  function register(id: string, rows: DemoReturnRow[], state: State = 'pending', expiresAt = Infinity) {
    if (!records.has(id)) records.set(id, { id, revision: 0, state, rows: structuredClone(rows), history: [], expiresAt })
  }

  function current(id: string) {
    const record = records.get(id)
    if (!record) throw new Error('El retiro simulado ya no está disponible.')
    if (record.state === 'pending' && now() >= record.expiresAt) {
      record.state = 'expired'
      record.revision++
    }
    return record
  }

  const get = (id: string) => structuredClone(current(id))
  const eliminated = () => Array.from(records.values()).filter(record => record.state === 'eliminated')
    .map(record => record.id)
  const unsettled = (record: RecordState) => record.history.at(-1)?.status === 'uncertain'

  async function apply(review: DemoReview, fixture: 'ok' | 'rejected' | 'interrupted' | 'lost-success' = 'ok') {
    const record = current(review.recordId)
    if (inFlight.has(record.id) || unsettled(record) || record.revision !== review.revision ||
      record.history.some(event => event.id === review.id)) {
      throw new Error('El retiro cambió o tiene un resultado pendiente. Actualiza antes de continuar.')
    }
    if (record.state !== 'pending') throw new Error('El retiro ya no está pendiente.')
    inFlight.add(record.id)
    try {
      let commit: () => void
      if (review.action === 'attach') {
        const { pdf, outcome, rowId } = review
        const row = record.rows.find(item => item.id === rowId)
        if (!row || !row.outcomes.some(item => item.id === outcome)) throw new Error('El estado seleccionado ya no está disponible.')
        if (row.attachment) throw new Error('La actuación ya tiene un PDF asociado.')
        if (pdf.source === 'archive' && pdf.version !== demoArchiveVersion(record.id, row.id)) {
          throw new Error('La versión seleccionada no está vigente para esta actuación.')
        }
        const { name, size, digest: reviewedDigest, source } = pdf
        const original = await prepareDemoPdf(name, pdf.bytes)
        const transferred = Uint8Array.from(original.bytes)
        const digest = await sha256(transferred)
        if (size !== transferred.length || reviewedDigest !== digest) {
          throw new Error('Los bytes del PDF cambiaron desde la revisión.')
        }
        commit = () => {
          row.outcome = outcome
          row.attachment = { name, size, digest, source }
        }
      } else if (review.action === 'close') {
        if (record.rows.some(row => !row.outcome || !row.attachment) || !record.rows.length) {
          throw new Error('Todas las actuaciones requieren un estado y un PDF asociado.')
        }
        commit = () => { record.state = 'closed' }
      } else {
        if (record.rows.some(row => row.attachment)) throw new Error('Ya hay un PDF asociado al retiro.')
        commit = () => { record.state = 'eliminated' }
      }
      if (current(record.id).state !== 'pending') throw new Error('El retiro ya no está pendiente.')
      if (fixture === 'ok' || fixture === 'lost-success') {
        commit()
        receiptByRecord.set(record.id, review.id)
      }
      record.revision++
      const status = fixture === 'ok' ? 'verified' : fixture === 'rejected' ? 'rejected' : 'uncertain'
      record.history.push({ id: review.id, action: review.action, status, at: new Date(now()).toISOString() })
      return get(record.id)
    } finally {
      inFlight.delete(record.id)
    }
  }

  function reconcile(id: string) {
    const record = current(id)
    const attempt = record.history.at(-1)
    if (attempt?.status === 'uncertain' && receiptByRecord.get(id) === attempt.id) {
      record.history.push({ ...attempt, status: 'verified', at: new Date(now()).toISOString() })
      record.revision++
    }
    return get(id)
  }

  return { register, get, eliminated, apply, reconcile }
}

export type DevolucionDemo = ReturnType<typeof createDevolucionDemo>
export type DemoReturnRecord = ReturnType<DevolucionDemo['get']>
