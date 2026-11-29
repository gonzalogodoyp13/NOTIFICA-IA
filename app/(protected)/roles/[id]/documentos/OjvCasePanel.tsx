'use client'

import { FileText, Search } from 'lucide-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useId, useState, type FormEvent } from 'react'

import {
  civilCaseReference, mockCaseNumber, type OjvCase, type OjvCourt, type OjvSearchResult,
} from '@/lib/ojv/case'
import mockReference from '@/lib/ojv/mock-reference.json'
import { useOjvConnection } from '@/lib/ojv/use-connection'

const fieldClass = 'block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900'

async function load<T>(endpoint: string, query: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const message = 'No se pudo conectar con la consulta OJV de prueba.'
  const response = await fetch(`${endpoint}?${new URLSearchParams(query)}`, { cache: 'no-store', signal })
    .catch(error => { throw signal?.aborted ? error : new Error(message) })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload?.ok) throw new Error(payload?.error?.message ?? message)
  return payload.data
}

export default function OjvCasePanel({
  rolId,
  caseNumber,
  tribunal,
}: {
  rolId: string
  caseNumber: string
  tribunal: string
}) {
  const [corte, setCorte] = useState('')
  const [selectedTribunal, setSelectedTribunal] = useState('')
  const [caseId, setCaseId] = useState('')
  const [cuadernoId, setCuadernoId] = useState('')

  const reference = civilCaseReference(caseNumber, tribunal)
  const eligible = reference?.tribunal === mockReference.tribunal &&
    caseNumber.trim().toUpperCase() === mockCaseNumber
  const endpoint = `/api/roles/${encodeURIComponent(rolId)}/ojv`
  const connection = useOjvConnection(eligible)
  const connected = connection.data?.status === 'connected'
  const cortes = useQuery({
    queryKey: ['ojv', rolId, 'cortes'],
    queryFn: ({ signal }) => load<OjvCourt[]>(endpoint, { action: 'cortes' }, signal),
    enabled: eligible && connected,
    retry: false,
  })
  const tribunales = useQuery({
    queryKey: ['ojv', rolId, 'tribunales', corte],
    queryFn: ({ signal }) => load<OjvCourt[]>(endpoint, { action: 'tribunales', corte }, signal),
    enabled: eligible && connected && Boolean(corte),
    retry: false,
  })
  const search = useMutation({
    mutationFn: (query: Record<string, string>) => load<OjvSearchResult>(endpoint, query),
  })
  const detail = useQuery({
    queryKey: ['ojv', rolId, 'detalle', caseId],
    queryFn: ({ signal }) => load<OjvCase>(endpoint, { action: 'detalle', id: caseId }, signal),
    enabled: eligible && connected && Boolean(caseId),
    retry: false,
  })
  const cuaderno = useQuery({
    queryKey: ['ojv', rolId, 'detalle', cuadernoId],
    queryFn: ({ signal }) => load<OjvCase>(endpoint, { action: 'detalle', id: cuadernoId }, signal),
    enabled: eligible && connected && Boolean(caseId && cuadernoId && detail.data),
    retry: false,
  })
  const activeCuaderno = cuadernoId ? cuaderno.data : detail.data
  const activeName = detail.data?.cuadernos.find(item => item.id === activeCuaderno?.selectedCuaderno)?.nombre
  const matchingTribunales = tribunales.data?.filter(item => item.nombre === reference?.tribunal)
  const canSearch = eligible && connected && Boolean(corte) && matchingTribunales?.some(item => item.id === selectedTribunal)
  const result = search.data

  function clearResult() {
    search.reset()
    setCaseId('')
    setCuadernoId('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSearch || !reference || search.isPending) return
    clearResult()
    search.mutate({
      action: 'buscar', ...reference, corte, tribunal: selectedTribunal,
    })
  }

  function pdfUrl(document: 'folio' | 'demanda', id: string, folio?: { cuaderno: string, numero: string }) {
    return `${endpoint}?${new URLSearchParams({ action: 'pdf', document, id, ...folio })}`
  }

  return (
    <section className="mb-5 overflow-hidden rounded-xl border border-slate-200 bg-white" aria-labelledby="ojv-heading">
      <header className="border-b border-slate-200 bg-slate-50 px-4 py-4 sm:px-6">
        <h2 id="ojv-heading" className="text-lg font-semibold text-slate-900">Mi Consulta de Receptor</h2>
        <p className="mt-1 text-sm text-slate-600">OJV de prueba · Datos sintéticos</p>
      </header>

      <div className="space-y-5 p-4 sm:p-6">
        {eligible && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <p role="status">
              {connection.isFetching ? 'Conectando con OJV…' :
                connected ? 'OJV conectado' :
                connection.data?.status === 'rejected' ? 'OJV rechazó las credenciales guardadas.' :
                connection.isError || connection.data?.status === 'unavailable' ? 'OJV de prueba no está disponible.' :
                'Configura tu conexión OJV para buscar.'}
            </p>
            <Link href="/ajustes/ojv" className="font-semibold text-blue-800 hover:underline">
              {connection.data?.status === 'unconfigured' ? 'Conectar cuenta OJV' : 'Ajustes de conexión'}
            </Link>
            {(connection.isError || connection.data?.status === 'unavailable') && (
              <button type="button" onClick={() => void connection.refetch()} disabled={connection.isFetching}
                className="font-semibold text-blue-800 hover:underline">Reintentar conexión</button>
            )}
          </div>
        )}
        {eligible ? (
          <form onSubmit={submit} aria-busy={search.isPending} className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <ReadOnlyField label="Competencia" value={reference.competencia} />
              <CourtSelect label="Corte" value={corte} options={cortes.data}
                placeholder={cortes.isLoading ? 'Cargando…' : 'Selecciona'}
                disabled={search.isPending} onChange={value => {
                  setCorte(value)
                  setSelectedTribunal('')
                  clearResult()
                }} />
              <CourtSelect label="Tribunal" value={selectedTribunal}
                options={matchingTribunales}
                placeholder={tribunales.isFetching ? 'Cargando…' : 'Selecciona'}
                disabled={search.isPending} onChange={value => {
                  setSelectedTribunal(value)
                  clearResult()
                }} />
              <ReadOnlyField label="Libro/Tipo" value={reference.libro} />
              <ReadOnlyField label="Rol" value={reference.rol} />
              <ReadOnlyField label="Año" value={reference.anio} />
            </div>
            <button
              type="submit"
              disabled={!canSearch || search.isPending}
              className="min-h-11 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-700 disabled:bg-slate-200 disabled:text-slate-600"
            >
              {search.isPending ? 'Buscando…' : 'Buscar'}
            </button>
          </form>
        ) : (
          <p className="text-sm text-slate-600">
            Abre el ROL <strong>{mockCaseNumber}</strong> del tribunal <strong>{mockReference.tribunal}</strong> para probar la consulta.
          </p>
        )}

        {corte && matchingTribunales?.length === 0 && (
          <p role="status" className="text-sm text-slate-600">Esta Corte no incluye el tribunal de la causa.</p>
        )}
        <RequestError error={cortes.error} retry={cortes.refetch} />
        <RequestError error={tribunales.error} retry={tribunales.refetch} />
        <RequestError error={search.error} />

        {connected && result && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-4 py-3">
            <div>
              <p className="font-semibold text-slate-900">{caseNumber}</p>
              <p className="text-sm text-slate-600">{result.caratula}</p>
            </div>
            <button
              type="button"
              aria-label="Abrir detalle de la causa"
              title="Abrir detalle de la causa"
              aria-expanded={Boolean(caseId)}
              aria-controls={caseId ? 'ojv-case-detail' : undefined}
              onClick={() => {
                setCaseId(caseId ? '' : result.id)
                setCuadernoId('')
              }}
              className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-200 text-blue-800 hover:bg-blue-50"
            >
              <Search size={20} aria-hidden="true" />
            </button>
          </div>
        )}

        {connected && result && caseId && (
          <section id="ojv-case-detail" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4">
              <h3 className="font-semibold text-slate-900">Detalle Causa Civil</h3>
              {detail.data?.demanda && (
                <a href={pdfUrl('demanda', detail.data.demanda)} target="_blank" rel="noopener noreferrer"
                  aria-label="Texto de demanda (nueva pestaña)"
                  className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-blue-800 hover:underline">
                  <FileText size={18} aria-hidden="true" /> Texto de demanda
                </a>
              )}
            </div>
            {detail.data && (
              <CourtSelect label="Historia Causa Cuaderno" value={cuadernoId || detail.data.selectedCuaderno}
                options={detail.data.cuadernos} onChange={setCuadernoId} />
            )}
            {(detail.isLoading || cuaderno.isLoading) && <p role="status" className="text-sm text-slate-600">Cargando folios…</p>}
            <RequestError error={detail.error} retry={detail.refetch} />
            <RequestError error={cuaderno.error} retry={cuaderno.refetch} />
            {activeCuaderno && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table aria-label={`Folios del cuaderno ${activeName}`} className="w-full text-left text-sm">
                  <thead className="border-y border-slate-200 text-slate-600">
                    <tr>
                      <th scope="col" className="px-3 py-2">Folio</th>
                      <th scope="col" className="px-3 py-2">Doc.</th>
                      <th scope="col" className="px-3 py-2">Trámite</th>
                      <th scope="col" className="px-3 py-2">Desc. Trámite</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-2">Fec. Trámite</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {activeCuaderno.folios.map(folio => {
                      const label = `Abrir PDF del folio ${folio.numero}, cuaderno ${activeName} (nueva pestaña)`
                      return (
                        <tr key={folio.id}>
                          <td className="px-3 py-2 tabular-nums">{folio.numero}</td>
                          <td className="px-3">
                            {folio.hasPdf ? (
                              <a
                                href={pdfUrl('folio', folio.id, {
                                  cuaderno: activeCuaderno.selectedCuaderno, numero: String(folio.numero),
                                })}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={label}
                                title={label}
                                className="inline-grid size-11 place-items-center rounded-lg text-blue-800 hover:bg-blue-50"
                              >
                                <FileText size={20} aria-hidden="true" />
                              </a>
                            ) : (
                              <span className="whitespace-nowrap text-xs text-slate-500">Sin PDF</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-slate-700">{folio.tramite || '—'}</td>
                          <td className="px-3 py-2 text-slate-700">{folio.descripcionTramite || '—'}</td>
                          <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700">{folio.fechaTramite || '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </section>
  )
}

function CourtSelect({ label, value, options, placeholder, disabled, onChange }: {
  label: string
  value: string
  options?: OjvCourt[]
  placeholder?: string
  disabled?: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className="min-w-0 space-y-1 text-sm font-medium text-slate-700">
      <label htmlFor={id}>{label}</label>
      <select id={id} className={fieldClass} value={value} required disabled={disabled || !options?.length}
        onChange={event => onChange(event.target.value)}>
        {placeholder && <option value="">{placeholder}</option>}
        {options?.map(option => <option key={option.id} value={option.id}>{option.nombre}</option>)}
      </select>
    </div>
  )
}

function RequestError({ error, retry }: { error: Error | null, retry?: () => void }) {
  if (!error) return null
  return (
    <div className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
      <p role="alert">{error.message}</p>
      {retry && <button type="button" onClick={retry} className="mt-2 font-semibold underline">Reintentar</button>}
    </div>
  )
}

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <label className="min-w-0 space-y-1 text-sm font-medium text-slate-700">
      <span>{label}</span>
      <input className={`${fieldClass} bg-slate-50`} value={value} readOnly />
    </label>
  )
}
