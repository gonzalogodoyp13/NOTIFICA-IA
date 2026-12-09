'use client'

import { useId, useState, type FormEvent } from 'react'
import { ExternalLink, FileText, Search } from 'lucide-react'

import { OjvBrowserError, requestOjvBrowser } from '@/lib/ojv/browser-client'
import { browserCompetencia, ojvHome, type OjvBrowserAction, type OjvBrowserConfig } from '@/lib/ojv/browser-protocol'
import { type OjvCourt } from '@/lib/ojv/case'
import { ojvCompetencias, ojvProfile, parseOjvCaseNumber, type OjvCompetencia } from '@/lib/ojv/competencia'

type SearchResult = { handle: string; caratula: string }
type Detail = {
  selectedCuaderno: string | null
  cuadernos: { handle: string, nombre: string }[]
  demanda: string | null
  folios: {
    handle: string | null
    numero: number | null
    tramite: string
    descripcionTramite?: string
    fechaTramite?: string
  }[]
}

const button = 'inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50'
const primary = 'inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50'
const select = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100'

function optionId(options: OjvCourt[], savedName?: string | null) {
  const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/[º°]/g, '').replace(/[^a-z0-9]/g, '')
  if (!savedName) return ''
  const matches = options.filter(option => normalize(option.nombre) === normalize(savedName))
  return matches.length === 1 ? matches[0].id : ''
}

export default function OjvBrowserPanel({ caseNumber, tribunalName, savedCompetencia, savedCourt, config }: {
  caseNumber: string, tribunalName: string, savedCompetencia?: string | null, savedCourt?: string | null, config: OjvBrowserConfig
}) {
  const heading = useId()
  const reference = parseOjvCaseNumber(caseNumber)
  const initialCompetencia = browserCompetencia.safeParse(savedCompetencia)
  const [competencia, setCompetencia] = useState<OjvCompetencia>(initialCompetencia.data ?? 'Civil')
  const [book, setBook] = useState(reference?.book ?? '')
  const profile = ojvProfile(competencia)
  const [status, setStatus] = useState<'disconnected' | 'pending' | 'connected' | 'expired'>('disconnected')
  const [courts, setCourts] = useState<OjvCourt[]>([])
  const [tribunals, setTribunals] = useState<OjvCourt[]>([])
  const [appealTypes, setAppealTypes] = useState<OjvCourt[]>([])
  const [court, setCourt] = useState('')
  const [tribunal, setTribunal] = useState('')
  const [result, setResult] = useState<SearchResult | null>(null)
  const [searched, setSearched] = useState(false)
  const [detail, setDetail] = useState<Detail | null>(null)
  const showFolio = competencia !== 'Cobranza' || detail?.folios.some(folio => folio.numero !== null)
  const [busy, setBusy] = useState<OjvBrowserAction['action'] | null>(null)
  const [error, setError] = useState('')
  const validBook = competencia === 'Corte Apelaciones' ? /^[1-9]\d{0,9}$/.test(book) : /^[A-Z0-9]{1,12}$/.test(book)
  const canSearch = Boolean(reference) && (!profile.court || !!court) &&
    (!profile.tribunal || !!tribunal) && (!profile.book || validBook)

  function clearCase() {
    setResult(null)
    setDetail(null)
    setSearched(false)
  }

  async function run<T>(action: OjvBrowserAction, onSuccess: (value: T) => void | Promise<void>) {
    setBusy(action.action)
    setError('')
    try {
      await onSuccess(await requestOjvBrowser<T>(action, config))
    } catch (error) {
      if (error instanceof OjvBrowserError) {
        if (error.code === 'session') setStatus('expired')
        if (error.code === 'pair' || error.code === 'portal' || error.code === 'extension') {
          setStatus(previous => previous === 'pending' && error.code === 'pair' ? 'pending' : 'disconnected')
        }
        if (['session', 'pair', 'portal', 'extension', 'case'].includes(error.code)) clearCase()
      }
      setError(error instanceof Error ? error.message : 'No se pudo completar la consulta OJV.')
    } finally {
      setBusy(null)
    }
  }

  async function applyCourts(value: OjvCompetencia, options: OjvCourt[]) {
    const useSavedOptions = !initialCompetencia.success || initialCompetencia.data === value
    const savedCourtId = useSavedOptions ? optionId(options, savedCourt) : ''
    setCourts(options)
    setCourt(savedCourtId)
    setTribunals([])
    setTribunal('')
    setAppealTypes([])
    if (savedCourtId && ojvProfile(value).tribunal) {
      const options = await requestOjvBrowser<OjvCourt[]>({ action: 'tribunals', competencia: value, court: savedCourtId }, config)
      setTribunals(options)
      setTribunal(optionId(options, tribunalName))
    }
    if (savedCourtId && value === 'Corte Apelaciones' && reference) {
      const choices = await requestOjvBrowser<OjvCourt[]>({ action: 'appealTypes', court: savedCourtId, year: reference.year }, config)
      applyAppealTypes(choices)
    }
  }

  function applyAppealTypes(choices: OjvCourt[]) {
    setAppealTypes(choices)
    const storedBook = reference?.book ?? ''
    setBook(choices.some(option => option.id === storedBook) ? storedBook : optionId(choices, storedBook))
  }

  function confirmPairing() {
    return run({ action: 'status' }, async () => {
      const options = profile.court
        ? await requestOjvBrowser<OjvCourt[]>({ action: 'courts', competencia }, config)
        : []
      await applyCourts(competencia, options)
      setStatus('connected')
    })
  }

  function selectCompetencia(value: OjvCompetencia) {
    setCompetencia(value)
    setBook(reference?.book ?? '')
    setCourts([])
    setCourt('')
    setTribunals([])
    setTribunal('')
    setAppealTypes([])
    clearCase()
    if (ojvProfile(value).court) {
      void run<OjvCourt[]>({ action: 'courts', competencia: value }, options => applyCourts(value, options))
    } else {
      setError('')
    }
  }

  function selectCourt(code: string) {
    setCourt(code)
    setTribunal('')
    setTribunals([])
    clearCase()
    if (competencia === 'Corte Apelaciones') {
      setAppealTypes([])
      setBook('')
      if (code && reference) {
        void run<OjvCourt[]>({ action: 'appealTypes', court: code, year: reference.year }, applyAppealTypes)
      }
    }
    if (code && profile.tribunal) void run<OjvCourt[]>({ action: 'tribunals', competencia, court: code }, options => {
      setTribunals(options)
      const selectedCourt = courts.find(item => item.id === code)
      if (!savedCourt || (selectedCourt && optionId([selectedCourt], savedCourt))) {
        setTribunal(optionId(options, tribunalName))
      }
    })
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!reference || !canSearch || busy) return
    clearCase()
    void run<SearchResult | null>({
      action: 'search', competencia, rol: reference.rol, year: reference.year,
      ...(profile.court && { court }),
      ...(profile.tribunal && { tribunal }),
      ...(profile.book && { book }),
    }, value => {
      setResult(value)
      setSearched(true)
    })
  }

  const openDetail = (handle: string) => run<Detail>({ action: 'detail', handle }, setDetail)
  const openPdf = (handle: string) => run({ action: 'pdf', handle }, () => undefined)
  const pdfButton = (handle: string, label: string) => (
    <button type="button" onClick={() => void openPdf(handle)} disabled={Boolean(busy)} className={button}
      aria-label={`${label} (nueva pestaña)`}>
      <FileText size={16} aria-hidden="true" /> {label}
    </button>
  )

  if (!reference) return null

  return (
    <section aria-labelledby={heading} className="mb-5 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:px-6">
        <div>
          <h2 id={heading} className="text-lg font-semibold text-slate-900">Mi Consulta de Receptor</h2>
          <p className="text-sm text-slate-600">Conexión con OJV desde Chrome</p>
        </div>
        {status === 'connected' && (
          <button type="button" className={button} disabled={Boolean(busy)}
            onClick={() => void run({ action: 'disconnect' }, () => {
              setStatus('disconnected')
              setCourt('')
              setTribunal('')
              setTribunals([])
              setAppealTypes([])
              clearCase()
            })}>Desconectar</button>
        )}
      </header>
      <div className="space-y-4 p-4 sm:p-6">
        <p role="status" className="text-sm font-medium text-slate-800">
          {status === 'connected' ? 'OJV conectado' : status === 'expired' ? 'Vuelve a iniciar sesión en OJV' : 'OJV sin vincular'}
        </p>
        {status !== 'connected' && (
          <div className="space-y-3">
            {status === 'pending' ? (
              <>
                <p className="max-w-xl text-sm text-slate-700">
                  Si ya tienes una sesión OJV abierta, usa esa misma pestaña. Pulsa allí el icono de Notifica IA · Conexión OJV.
                  Cuando aparezca OK, vuelve a esta pestaña y comprueba la conexión.
                </p>
                <div className="flex flex-wrap gap-2">
                  <a href={ojvHome} target="_blank" rel="noopener noreferrer" className={button}>
                    Abrir OJV si aún no tienes sesión <ExternalLink size={14} aria-hidden="true" />
                  </a>
                  <button type="button" className={primary} disabled={Boolean(busy)}
                    onClick={() => void confirmPairing()}>Comprobar conexión</button>
                  <button type="button" className={button} disabled={Boolean(busy)}
                    onClick={() => void run({ action: 'prepare' }, () => setStatus('pending'))}>Preparar nueva vinculación</button>
                </div>
              </>
            ) : (
              <>
                {status === 'expired' && <p className="text-sm text-slate-700">
                  Inicia sesión en la pestaña OJV vinculada. Si la cerraste, vincula una nueva.
                </p>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={primary} disabled={Boolean(busy)}
                    onClick={() => void run({ action: 'prepare' }, () => setStatus('pending'))}>Vincular pestaña de OJV</button>
                  <button type="button" className={button} disabled={Boolean(busy)}
                    onClick={() => void confirmPairing()}>Comprobar conexión</button>
                </div>
              </>
            )}
          </div>
        )}
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
        {busy && <p role="status" className="text-sm text-slate-600">Conectando con el navegador…</p>}
        {status === 'connected' && (
          <form onSubmit={search} className="space-y-3">
            <p className="text-sm text-slate-700"><strong>{caseNumber}</strong>{tribunalName && ` · ${tribunalName}`}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-800">Competencia
                <select className={select} value={competencia} disabled={Boolean(busy)} onChange={event => {
                  const parsed = browserCompetencia.safeParse(event.target.value)
                  if (parsed.success) selectCompetencia(parsed.data)
                }}>
                  {ojvCompetencias.map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
              {profile.court && <label className="text-sm font-medium text-slate-800">Corte
                <select className={select} value={court} onChange={event => selectCourt(event.target.value)} required disabled={Boolean(busy)}>
                  <option value="">Selecciona una corte</option>
                  {courts.map(item => <option key={item.id} value={item.id}>{item.nombre}</option>)}
                </select>
              </label>}
              {profile.tribunal && <label className="text-sm font-medium text-slate-800">Tribunal
                <select className={select} value={tribunal} onChange={event => {
                  setTribunal(event.target.value)
                  clearCase()
                }} required disabled={!court || Boolean(busy)}>
                  <option value="">Selecciona un tribunal</option>
                  {tribunals.map(item => <option key={item.id} value={item.id}>{item.nombre}</option>)}
                </select>
              </label>}
              {profile.book && <label className="text-sm font-medium text-slate-800">
                {competencia === 'Corte Apelaciones' ? 'Tipo de causa' : 'Libro / Tipo'}
                {competencia === 'Corte Apelaciones' && appealTypes.length > 0 ? (
                  <select className={select} value={book} required disabled={Boolean(busy)}
                    onChange={event => { setBook(event.target.value); clearCase() }}>
                    <option value="">Selecciona un tipo de causa</option>
                    {appealTypes.map(item => <option key={item.id} value={item.id}>{item.nombre}</option>)}
                  </select>
                ) : (
                  <input className={select} value={book} maxLength={12} required
                    disabled={Boolean(busy) || (competencia === 'Corte Apelaciones' && !court)}
                    placeholder={competencia === 'Corte Apelaciones' ? 'Código OJV' : undefined}
                    onChange={event => {
                      setBook(event.target.value.trim().toUpperCase())
                      clearCase()
                    }} />
                )}
              </label>}
            </div>
            <button type="submit" className={primary} disabled={!canSearch || Boolean(busy)}>Buscar</button>
          </form>
        )}
        {searched && !result && <p role="status" className="text-sm text-slate-700">OJV no encontró la causa.</p>}
        {result && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
            <p className="text-sm text-slate-900">{result.caratula || caseNumber}</p>
            {!detail && (
              <button type="button" className={button} disabled={Boolean(busy)} onClick={() => void openDetail(result.handle)}>
                <Search size={16} aria-hidden="true" /> Abrir detalle
              </button>
            )}
          </div>
        )}
        {detail && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold text-slate-900">Detalle de la causa · {competencia}</h3>
              {detail.demanda && pdfButton(detail.demanda, 'Texto de demanda')}
            </div>
            {detail.cuadernos.length > 0 && <label className="block max-w-md text-sm font-medium text-slate-800">Historia Causa Cuaderno
              <select className={select} value={detail.selectedCuaderno ?? ''} disabled={Boolean(busy)}
                onChange={event => void openDetail(event.target.value)}>
                {detail.cuadernos.map(item => <option key={item.handle} value={item.handle}>{item.nombre}</option>)}
              </select>
            </label>}
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table aria-label={showFolio ? 'Folios del cuaderno' : 'Actuaciones del cuaderno'} className="w-full text-left text-sm">
                <thead className="bg-slate-50"><tr>
                  {showFolio && <th scope="col" className="p-2">Folio</th>}
                  <th scope="col" className="p-2">Doc.</th>
                  <th scope="col" className="p-2">Trámite</th>
                  <th scope="col" className="p-2">Desc. Trámite</th>
                  <th scope="col" className="whitespace-nowrap p-2">Fec. Trámite</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-200">
                  {detail.folios.map((folio, index) => (
                    <tr key={folio.handle ?? `${folio.numero}-${index}`}>
                      {showFolio && <td className="p-2 tabular-nums">{folio.numero ?? '—'}</td>}
                      <td className="p-2">{folio.handle ? pdfButton(folio.handle,
                        folio.numero === null ? `PDF trámite ${index + 1}` : `PDF folio ${folio.numero}`) : 'Sin PDF'}</td>
                      <td className="p-2">{folio.tramite || '—'}</td>
                      <td className="p-2">{folio.descripcionTramite || '—'}</td>
                      <td className="whitespace-nowrap p-2 tabular-nums">{folio.fechaTramite || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
