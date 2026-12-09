'use client'

import { useEffect, useRef, useState } from 'react'
import { demoPdfLimit, loadDemoArchivePdf, prepareDemoPdf, type DemoReturnRecord,
  type DemoPdf, type DemoReview, type DevolucionDemo } from '@/lib/ojv/devolucion-demo'

const card = 'space-y-3 rounded-xl border border-slate-200 p-4'
const button = 'rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50'
const primary = button + ' border-teal-900 bg-teal-900 text-white'
const field = 'mt-1 block min-h-10 w-full rounded-lg border border-slate-300 bg-white p-2'
const actionLabel = { attach: 'Asociar PDF', close: 'Cerrar retiro', eliminate: 'Eliminar retiro' }
const statusLabel = { verified: 'Verificado', rejected: 'Rechazado', uncertain: 'Resultado incierto' }
const recordLabel = { pending: 'Pendiente', closed: 'Realizada', eliminated: 'Eliminado', expired: 'Vencido' }
type Draft = { outcome?: string; pdf?: DemoPdf }
type Target = { id: string; rit: string; court: string; book: string; opened: string }

function PdfPreview({ pdf }: { pdf: DemoPdf }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([pdf.bytes], { type: 'application/pdf' }))
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [pdf])
  return <div className="space-y-1 text-sm">
    <p>{pdf.name} · {pdf.size.toLocaleString('es-CL')} bytes</p>
    {url && <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-900 underline">
      Vista previa del PDF
    </a>}
  </div>
}

export default function OjvDevolucionSimulation({ store, target }: { store: DevolucionDemo; target: Target }) {
  const [record, setRecord] = useState<DemoReturnRecord>(() => store.get(target.id))
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [review, setReview] = useState<DemoReview | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const lock = useRef(false)
  const unresolved = record.history.at(-1)?.status === 'uncertain'
  const editable = record.state === 'pending' && !unresolved
  const hasAttachment = record.rows.some(row => row.attachment)
  const complete = record.rows.length > 0 && record.rows.every(row => row.outcome && row.attachment)

  function updateDraft(rowId: string, next: Draft) {
    setDrafts(previous => ({ ...previous, [rowId]: { ...previous[rowId], ...next } }))
  }

  async function run(work: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setMessage('')
    try {
      await work()
    } catch (error) {
      setRecord(store.get(target.id))
      setMessage(error instanceof Error ? error.message : 'No se pudo completar la simulación.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function begin(action: DemoReview['action'], rowId?: string) {
    const base = { id: crypto.randomUUID(), recordId: target.id, revision: record.revision }
    if (action === 'attach') {
      const draft = rowId ? drafts[rowId] : undefined
      if (rowId && draft?.pdf && draft.outcome) {
        setReview({ ...base, action, rowId, outcome: draft.outcome, pdf: draft.pdf })
      }
    } else setReview({ ...base, action })
  }

  const reviewRow = review?.action === 'attach' ? record.rows.find(row => row.id === review.rowId) : undefined
  return <fieldset disabled={busy} aria-busy={busy} className="min-w-0 space-y-4 rounded-xl border border-teal-200 p-4">
    <legend className="px-2 font-semibold text-teal-950">Devolución simulada</legend>
    <p role="status">{recordLabel[record.state]}{message ? ` · ${message}` : ''}</p>
    {unresolved && <button className={button} onClick={() => setRecord(store.reconcile(target.id))}>Conciliar resultado</button>}
    <button className={button} disabled={!!review} onClick={() => setRecord(store.get(target.id))}>Actualizar retiro</button>
    {record.rows.map(row => {
      const draft = drafts[row.id]
      return <article key={row.id} className={card}>
        <h4 className="font-semibold">{row.party} · {row.action}</h4>
        {row.attachment ? <>
          <p>{row.outcomes.find(option => option.id === row.outcome)?.label}</p>
          <p>PDF asociado · {row.attachment.name}</p>
          <p className="break-all text-xs text-slate-600">SHA-256 · {row.attachment.digest}</p>
        </> : editable && <>
          <label className="block">Estado de notificación
            <select className={field} disabled={!!review} value={draft?.outcome ?? ''}
              onChange={event => updateDraft(row.id, { outcome: event.target.value })}>
              <option value="">Seleccionar</option>
              {row.outcomes.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-3">
            <button className={button} disabled={!!review} onClick={() => {
              updateDraft(row.id, { pdf: undefined })
              void run(async () => updateDraft(row.id, { pdf: await loadDemoArchivePdf(target.id, row) }))
            }}>Seleccionar desde Firmados de ejemplo</button>
            <label className="block text-sm font-medium">PDF local
              <input className={field} disabled={!!review} type="file" accept=".pdf,application/pdf" onChange={event => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                if (!file) return
                updateDraft(row.id, { pdf: undefined })
                void run(async () => {
                  if (file.size > demoPdfLimit) throw new Error('El límite del PDF simulado es 10 MiB.')
                  updateDraft(row.id, { pdf: await prepareDemoPdf(file.name, new Uint8Array(await file.arrayBuffer())) })
                })
              }}/>
            </label>
          </div>
          {draft?.pdf && <PdfPreview key={draft.pdf.digest} pdf={draft.pdf}/>}
          <button className={button} disabled={!!review || !draft?.outcome || !draft.pdf}
            onClick={() => begin('attach', row.id)}>Revisar asociación</button>
        </>}
      </article>
    })}
    {editable && <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={!!review || !complete} onClick={() => begin('close')}>Revisar cierre</button>
        <button className={button} disabled={!!review || hasAttachment} onClick={() => begin('eliminate')}>Revisar eliminación</button>
      </div>
      {!complete && <p className="text-sm">Cada actuación requiere un estado y un PDF asociado para cerrar.</p>}
      {hasAttachment && <p className="text-sm">La asociación de un PDF bloquea la eliminación.</p>}
    </div>}
    {review && <section className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4" aria-label="Revisión de la operación">
      <h4 className="font-semibold">{actionLabel[review.action]} · Confirmación simulada</h4>
      <p>{target.rit} · {target.court} · {target.book} · {target.opened}</p>
      {review.action === 'attach' ? <>
        <p>{reviewRow?.party} · {reviewRow?.action} · {reviewRow?.outcomes.find(option => option.id === review.outcome)?.label}</p>
        <PdfPreview pdf={review.pdf}/>
        <p>Asociar este PDF impide eliminar todo el retiro simulado.</p>
      </> : <ul className="list-disc pl-5">{record.rows.map(row =>
        <li key={row.id}>{row.party} · {row.action}{review.action === 'close' &&
          ` · ${row.outcomes.find(option => option.id === row.outcome)?.label} · ${row.attachment?.name}`}</li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        <button className={button} onClick={() => setReview(null)}>Cancelar</button>
        <button className={primary} onClick={() => {
          setReview(null)
          void run(async () => {
            const result = await store.apply(review)
            if (review.action === 'attach') updateDraft(review.rowId, { pdf: undefined })
            setRecord(result)
            setMessage(statusLabel[result.history.at(-1)!.status])
          })
        }}>Confirmar simulación</button>
      </div>
    </section>}
    {!!record.history.length && <details open>
      <summary className="font-semibold">Historial simulado</summary>
      <ul className="list-disc pl-5">{record.history.map((event, index) =>
        <li key={`${event.id}/${index}`}>{actionLabel[event.action]} · {statusLabel[event.status]}</li>)}</ul>
    </details>}
  </fieldset>
}
