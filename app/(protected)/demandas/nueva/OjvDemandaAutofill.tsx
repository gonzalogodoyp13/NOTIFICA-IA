'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { FileSearch, LoaderCircle } from 'lucide-react'
import { readApiError } from '@/lib/api/client'
import { ojvOptionId, splitOjvCaratula, type AutofillOutput } from '@/lib/ojv/autofill'
import { requestOjvBrowser, OjvBrowserError } from '@/lib/ojv/browser-client'
import { browserCompetencia, ojvHome, type OjvBrowserAction, type OjvBrowserConfig } from '@/lib/ojv/browser-protocol'
import type { OjvCourt } from '@/lib/ojv/case'
import { ojvProfile, parseOjvCaseNumber } from '@/lib/ojv/competencia'
import OjvAutofillReview, { OjvAutofillDialog, ojvPrimary, ojvSecondary } from './OjvAutofillReview'

type Detail = {
  selectedCuaderno: string | null
  cuadernos: { handle: string; nombre: string }[]
  demanda: string | null
  folios: { handle: string | null; numero: number | null; tramite: string; descripcionTramite?: string; fechaTramite?: string }[]
}
type Caratula = NonNullable<ReturnType<typeof splitOjvCaratula>>

export default function OjvDemandaAutofill({ competencia, corte, tribunal, rol, existingAmount, aiConfigured, config, applyTitle, applyReview }: {
  competencia: string
  corte: string
  tribunal: string
  rol: string
  existingAmount: string
  aiConfigured: boolean
  config: OjvBrowserConfig
  applyTitle: (title: Caratula, replace: boolean) => boolean
  applyReview: (amount: number | null, rows: AutofillOutput['ejecutados']) => void
}) {
  const request = <T,>(action: OjvBrowserAction) => requestOjvBrowser<T>(action, config)
  const category = browserCompetencia.safeParse(competencia).data
  const profile = category ? ojvProfile(category) : null
  const reference = parseOjvCaseNumber(rol)
  const blocked = !profile ? 'Selecciona la competencia.'
    : profile.court && !corte ? 'Selecciona la corte.'
      : profile.tribunal && !tribunal ? 'Selecciona el tribunal.'
        : !reference ? 'Ingresa el ROL o RIT con su año.'
          : profile.tribunal && !/^[A-Z0-9]{1,12}$/.test(reference.book) ? 'Incluye el prefijo en el ROL o RIT.'
            : ''
  const [progress, setProgress] = useState('')
  const [error, setError] = useState<{ message: string; code?: string }>()
  const [pairing, setPairing] = useState(false)
  const [appealTypes, setAppealTypes] = useState<OjvCourt[]>([])
  const [appealType, setAppealType] = useState('')
  const [detail, setDetail] = useState<Detail>()
  const [picker, setPicker] = useState(false)
  const [review, setReview] = useState<{ data: AutofillOutput; source: string }>()
  const [title, setTitle] = useState<{ raw: string; split: Caratula | null }>()
  const [titleApplied, setTitleApplied] = useState(false)
  const work = useRef<AbortController | null>(null)
  const latestTitleHandler = useRef(applyTitle)
  useLayoutEffect(() => { latestTitleHandler.current = applyTitle }, [applyTitle])
  useLayoutEffect(() => () => {
    work.current?.abort()
    work.current = null
  }, [])

  async function run(message: string, action: (signal: AbortSignal) => Promise<void>) {
    if (work.current) return
    const controller = new AbortController()
    work.current = controller
    setError(undefined)
    setProgress(message)
    try {
      await action(controller.signal)
    } catch (failure) {
      if (!controller.signal.aborted) setError({
        message: failure instanceof Error ? failure.message : 'No se pudo completar el relleno automático.',
        code: failure instanceof OjvBrowserError ? failure.code : undefined,
      })
    } finally {
      if (work.current === controller) {
        work.current = null
        setProgress('')
      }
    }
  }

  async function extract(handle: string, source: string, signal: AbortSignal) {
    setProgress('Leyendo el PDF de OJV…')
    const encoded = await request<string>({ action: 'readPdf', handle })
    signal.throwIfAborted()
    const { readOjvPdfText } = await import('@/lib/ojv/pdf-text')
    const pages = await readOjvPdfText(encoded, signal)
    signal.throwIfAborted()
    setProgress('Preparando sugerencias…')
    const response = await fetch('/api/demandas/autofill', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ competencia: category, pages }),
    })
    if (!response.ok) throw new Error(await readApiError(response, 'No se pudo analizar el PDF.'))
    const { data } = await response.json() as { data: AutofillOutput }
    signal.throwIfAborted()
    setPicker(false)
    setReview({ data, source })
  }

  function lookup() {
    if (!category || !profile || !reference || blocked) return
    void run('Buscando la causa en OJV…', async signal => {
      setDetail(undefined)
      setPicker(false)
      setReview(undefined)
      await request({ action: 'status' })
      signal.throwIfAborted()
      setPairing(false)
      let court = ''
      let courtTribunal = ''
      let book = profile.book ? reference.book : ''
      if (profile.court) {
        const options = await request<OjvCourt[]>({ action: 'courts', competencia: category })
        signal.throwIfAborted()
        court = ojvOptionId(options, corte)
        if (!court) throw new Error('OJV no reconoce la corte seleccionada para esta competencia.')
      }
      if (profile.tribunal) {
        const options = await request<OjvCourt[]>({ action: 'tribunals', competencia: category, court })
        signal.throwIfAborted()
        courtTribunal = ojvOptionId(options, tribunal)
        if (!courtTribunal) throw new Error('OJV no reconoce el tribunal en la corte seleccionada.')
      }
      if (category === 'Corte Apelaciones') {
        const options = await request<OjvCourt[]>({ action: 'appealTypes', court, year: reference.year })
        signal.throwIfAborted()
        setAppealTypes(options)
        book = options.find(option => option.id === (appealType || book))?.id || ojvOptionId(options, book)
        if (!book) {
          if (!options.length) throw new Error('OJV no devolvió tipos de causa para esta corte y año.')
          return
        }
        setAppealType(book)
      }
      const result = await request<{ handle: string; caratula: string } | null>({
        action: 'search', competencia: category, rol: reference.rol, year: reference.year,
        ...(court && { court }), ...(courtTribunal && { tribunal: courtTribunal }), ...(book && { book }),
      })
      signal.throwIfAborted()
      if (!result) throw new Error('OJV no encontró una causa con esos datos.')
      const titleParts = splitOjvCaratula(result.caratula)
      setTitle({ raw: result.caratula, split: titleParts })
      setTitleApplied(titleParts !== null && latestTitleHandler.current(titleParts, false))
      if (!aiConfigured) return
      setProgress('Abriendo el detalle en OJV…')
      const resultDetail = await request<Detail>({ action: 'detail', handle: result.handle })
      signal.throwIfAborted()
      setDetail(resultDetail)
      if (resultDetail.demanda) {
        try {
          await extract(resultDetail.demanda, 'Texto de demanda · OJV', signal)
        } catch (failure) {
          if (!signal.aborted && !(failure instanceof OjvBrowserError && failure.code === 'session')) setPicker(true)
          throw failure
        }
      } else {
        setPicker(true)
      }
    })
  }

  function chooseCuaderno(handle: string) {
    void run('Cargando folios…', async signal => {
      const result = await request<Detail>({ action: 'detail', handle })
      signal.throwIfAborted()
      setDetail(result)
    })
  }

  const needsPair = error?.code === 'pair' || error?.code === 'portal'

  return (
    <section aria-label="Relleno automático desde OJV" className="mt-3 rounded-xl border border-sky-100 bg-sky-50/70 px-4 py-3">
      {appealTypes.length > 0 && (
        <label className="mb-3 block text-sm font-medium text-slate-800">
          Tipo de causa en OJV
          <select className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 sm:max-w-xs"
            value={appealType} disabled={Boolean(progress)} onChange={event => {
              setAppealType(event.target.value)
              setDetail(undefined)
              setTitle(undefined)
            }}>
            <option value="">Seleccionar tipo de causa</option>
            {appealTypes.map(option => <option key={option.id} value={option.id}>{option.nombre}</option>)}
          </select>
        </label>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" className={ojvPrimary} disabled={Boolean(blocked || progress)} onClick={lookup}>
          <FileSearch size={17} aria-hidden="true" /> Rellenar automáticamente
        </button>
        <span className="text-sm text-slate-600">{blocked || (aiConfigured
          ? 'El texto del PDF se envía al servicio de IA para preparar sugerencias.'
          : 'Carátula desde OJV. La extracción por IA aún no está configurada.')}</span>
      </div>
      {progress && !picker && <p role="status" className="mt-2 flex items-center gap-2 text-sm text-slate-700">
        <LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true" /> {progress}
      </p>}
      {error && !picker && <p role="alert" className="mt-2 text-sm text-rose-800">{error.message}</p>}
      {(needsPair || pairing || error?.code === 'session') && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {needsPair && !pairing && <button type="button" className={ojvSecondary} onClick={() => void run('Preparando vinculación…', async signal => {
            await request({ action: 'prepare' })
            signal.throwIfAborted()
            setPairing(true)
          })}>Vincular pestaña de OJV</button>}
          {(pairing || error?.code === 'session') && <a href={ojvHome} target="_blank" rel="noopener noreferrer" className={ojvSecondary}>Abrir OJV</a>}
          {pairing && <p className="text-sm text-slate-700">Inicia sesión en OJV, pulsa el icono de la extensión allí y vuelve a usar Rellenar automáticamente.</p>}
        </div>
      )}
      {title && (
        <div className="mt-2 text-sm text-slate-700">
          {titleApplied ? <p role="status">Carátula incorporada desde OJV.</p> : (
            <p>{title.raw ? <>Caratulado en OJV <strong>{title.raw}</strong></> : 'OJV no devolvió un caratulado.'}
              {title.raw && !title.split && ' Completa manualmente las dos partes de la carátula.'}
            </p>
          )}
          {title.split && !titleApplied && <button type="button" className={ojvSecondary + ' mt-2'} onClick={() => {
            if (title.split) setTitleApplied(latestTitleHandler.current(title.split, true))
          }}>Reemplazar carátula con OJV</button>}
        </div>
      )}
      {detail && !picker && !review && <button type="button" className={ojvSecondary + ' mt-2'}
        disabled={Boolean(progress)} onClick={() => { setError(undefined); setPicker(true) }}>Elegir PDF de los folios</button>}
      {picker && detail && (
        <OjvAutofillDialog title="Elegir PDF de la causa" source={rol}
          close={() => {
            if (work.current) {
              work.current.abort()
              setDetail(undefined)
            }
            setPicker(false)
          }}>
          {detail.cuadernos.length > 1 && <label className="mb-3 block text-sm font-semibold">
            Cuaderno
            <select className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              value={detail.selectedCuaderno ?? ''} disabled={Boolean(progress)} onChange={event => chooseCuaderno(event.target.value)}>
              {detail.cuadernos.map(item => <option key={item.handle} value={item.handle}>{item.nombre}</option>)}
            </select>
          </label>}
          {progress && <p role="status" className="mb-2 text-sm text-slate-700">{progress}</p>}
          {error && <p role="alert" className="mb-2 text-sm text-rose-800">{error.message}</p>}
          <p className="mb-3 text-sm text-slate-600">Selecciona el folio que contiene la demanda para preparar las sugerencias.</p>
          {detail.folios.some(folio => folio.handle) ? (
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {detail.folios.map(folio => {
                const handle = folio.handle
                if (!handle) return null
                const label = folio.numero === null ? 'PDF del folio' : `Folio ${folio.numero}`
                const description = [folio.tramite, folio.descripcionTramite, folio.fechaTramite].filter(Boolean).join(' · ')
                return <li key={handle} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 text-sm"><strong>{label}</strong>{description && <p className="break-words text-slate-600">{description}</p>}</div>
                  <button type="button" className={ojvSecondary} disabled={Boolean(progress)}
                    aria-label={`Usar ${label}${description ? ` · ${description}` : ''}`}
                    onClick={() => void run('Leyendo el PDF de OJV…', signal => extract(handle, [
                      label, detail.cuadernos.find(item => item.handle === detail.selectedCuaderno)?.nombre, description,
                    ].filter(Boolean).join(' · '), signal))}>Usar PDF</button>
                </li>
              })}
            </ul>
          ) : <p className="text-sm text-slate-700">Este cuaderno no tiene PDFs disponibles. Puedes completar el formulario manualmente.</p>}
        </OjvAutofillDialog>
      )}
      {review && <OjvAutofillReview data={review.data} source={review.source} existingAmount={existingAmount}
        close={() => setReview(undefined)} apply={(amount, rows) => {
          applyReview(amount, rows)
          setReview(undefined)
        }} />}
    </section>
  )
}
