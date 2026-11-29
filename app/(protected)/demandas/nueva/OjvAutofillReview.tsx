'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { formatCuantiaCLP } from '@/lib/utils/cuantia'
import type { AutofillOutput } from '@/lib/ojv/autofill'

export const ojvPrimary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-sky-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-900 disabled:opacity-50'
export const ojvSecondary = 'inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50'

export function OjvAutofillDialog({ title, source, children, footer, close }: {
  title: string
  source: string
  children: ReactNode
  footer?: ReactNode
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  return (
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close() }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/40"
      onKeyDown={event => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault()
      }}>
      <div className="flex max-h-[90dvh] flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4 sm:px-6">
          <div>
            <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-slate-600">{source}</p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={close}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900">
            <X size={19} aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto px-5 py-4 sm:px-6">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3 sm:px-6">{footer}</footer>}
      </div>
    </dialog>
  )
}

type Ejecutado = AutofillOutput['ejecutados'][number]

function PageReference({ page }: { page: number | null }) {
  return page === null ? null : <span className="shrink-0 text-xs font-medium text-slate-500">Pág. {page}</span>
}

export default function OjvAutofillReview({ data, source, existingAmount, apply, close }: {
  data: AutofillOutput
  source: string
  existingAmount: string
  apply: (amount: number | null, rows: Ejecutado[]) => void
  close: () => void
}) {
  const [amountSelected, setAmountSelected] = useState(data.cuantia.pesos !== null && !existingAmount.trim())
  const [selected, setSelected] = useState<number[]>([])
  const amount = data.cuantia

  return (
    <OjvAutofillDialog title="Revisar datos del PDF" source={source} close={close} footer={(
      <>
        <button type="button" className={ojvSecondary} onClick={close}>Cerrar</button>
        <button type="button" className={ojvPrimary} disabled={!amountSelected && !selected.length}
          onClick={() => apply(amountSelected ? amount.pesos : null, data.ejecutados.filter((_, index) => selected.includes(index)))}>
          Aplicar seleccionados
        </button>
      </>
    )}>
      <div className="space-y-5">
        <section className="rounded-xl border border-sky-100 bg-sky-50 px-4 py-3">
          <h3 className="text-sm font-semibold text-sky-950">Cuantía</h3>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
            {amount.pesos !== null ? (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 rounded border-slate-300 text-sky-800"
                  checked={amountSelected} onChange={event => setAmountSelected(event.target.checked)} />
                <span>
                  <strong className="tabular-nums">${formatCuantiaCLP(amount.pesos)} CLP</strong>
                  {existingAmount.trim() && <span className="block text-xs text-slate-600">Reemplazar la cuantía del formulario</span>}
                </span>
              </label>
            ) : <p className="text-sm text-slate-600">No se encontró un monto único en pesos para aplicar.</p>}
            <PageReference page={amount.pagina} />
          </div>
          {amount.texto && <p className="mt-2 text-sm text-slate-700">{amount.texto}</p>}
        </section>

        <section>
          <h3 className="text-sm font-semibold">Ejecutados</h3>
          {data.ejecutados.length ? (
            <ul className="mt-2 divide-y divide-slate-200 rounded-xl border border-slate-200">
              {data.ejecutados.map((row, index) => (
                <li key={index}>
                  <label className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-slate-50">
                    <input type="checkbox" className="mt-1 rounded border-slate-300 text-sky-800"
                      checked={selected.includes(index)} onChange={event => setSelected(values =>
                        event.target.checked ? [...values, index] : values.filter(value => value !== index))} />
                    <span className="min-w-0 flex-1 text-sm">
                      <strong className="block break-words font-semibold">{row.nombre || 'Nombre por completar'}</strong>
                      <span className="block break-words text-slate-600">{row.rut || 'RUT por completar'} · {row.direccion || 'Sin dirección'} · {row.comuna || 'Sin comuna'}</span>
                    </span>
                    <PageReference page={row.pagina} />
                  </label>
                </li>
              ))}
            </ul>
          ) : <p className="mt-1 text-sm text-slate-600">El PDF no identificó ejecutados para seleccionar.</p>}
        </section>

        <section>
          <h3 className="text-sm font-semibold">Demandantes</h3>
          {data.demandantes.length ? (
            <ul className="mt-1 space-y-1 text-sm text-slate-700">
              {data.demandantes.map((party, index) => (
                <li className="flex justify-between gap-3" key={index}>
                  <span>{[party.nombre, party.rut].filter(Boolean).join(' · ') || 'Datos incompletos'}</span>
                  <PageReference page={party.pagina} />
                </li>
              ))}
            </ul>
          ) : <p className="mt-1 text-sm text-slate-600">El PDF no identificó demandantes.</p>}
        </section>

        {data.otrasPartes.length > 0 && (
          <section>
            <h3 className="text-sm font-semibold">Otras partes del documento</h3>
            <ul className="mt-1 space-y-1 text-sm text-slate-700">
              {data.otrasPartes.map((party, index) => (
                <li className="flex justify-between gap-3" key={index}>
                  <span>{[party.nombre, party.rut, party.rol].filter(Boolean).join(' · ') || 'Rol por revisar'}</span>
                  <PageReference page={party.pagina} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </OjvAutofillDialog>
  )
}
