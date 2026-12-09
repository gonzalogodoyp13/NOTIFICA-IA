'use client'

import { useRef, useState } from 'react'
import { requestOjvBrowser } from '@/lib/ojv/browser-client'
import type { OjvBrowserConfig } from '@/lib/ojv/browser-protocol'
import { firstPageHandle, pilotRequest, pilotResult, selectedActions, type Request, type Result, type CaseResult } from '@/lib/ojv/pilot'
import { parseOjvCaseNumber } from '@/lib/ojv/competencia'
import type { createDemo } from '@/lib/ojv/pilot-demo'
import OjvDevolucionSimulation from './OjvDevolucionSimulation'
import type { CaseScope } from '@/lib/ojv/workspace-fixtures'
import { estimatedRetiroDate, isSyntheticRetiro, type RetiroSimulationRequest, type RetiroSnapshot } from '@/lib/ojv/retiro-operation'
import type { RetiroLiveSnapshot } from '@/lib/ojv/retiro-operation'
import { submitReviewedRetiro, type RetiroFailureStep } from '@/lib/ojv/retiro-client'

const button = 'min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50'
const primary = 'min-h-10 rounded-lg bg-teal-900 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50'
const input = 'mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base'
const panel = 'space-y-3 rounded-xl border border-slate-200 p-4'
const normalize = (s:string) => s.normalize('NFD').replace(/[\u0300-\u036f.º°]/g,'').toLowerCase().replace(/^c\s*a\s+de\s+/,'').trim()
type Options = {id:string;label:string}[]
const durableSimulation = process.env.NEXT_PUBLIC_OJV_DURABLE_SIMULATION === 'true'

const retiroFailureLabel: Record<RetiroFailureStep, string> = {
  claim: 'Notifica IA no pudo confirmar la autorización de un solo uso.',
  'extension-response': 'La extensión no devolvió un paso verificable.',
  'verify-ticket': 'La extensión no pudo validar la autorización del retiro.',
  'verify-pair': 'La extensión no pudo verificar la pestaña vinculada.',
  'reopen-case': 'La extensión no pudo volver a abrir la causa y el cuaderno.',
  'check-assignments': 'La tabla de litigantes no coincidió con la revisión.',
  'open-editor': 'La extensión no pudo abrir el editor del litigante.',
  'select-action': 'La extensión no pudo seleccionar la actuación revisada.',
  'save-action': 'La extensión no pudo verificar que el check verde guardó la actuación.',
  'open-confirmation': 'La extensión no pudo abrir y verificar el diálogo Retirar.',
  'check-confirmation': 'La extensión no pudo verificar los controles antes de confirmar.',
  'manual-confirmation': 'La extensión no observó una confirmación manual en el diálogo de OJV.',
  'desktop-confirmation': 'El asistente de Windows no pudo confirmar el botón Retirar en OJV.',
  'read-success': 'OJV no mostró un mensaje verificable de Retiro exitoso tras el intento de confirmación.',
  journal: 'Notifica IA no pudo registrar el resultado.',
}
type Stage = 'PREPARED' | 'DISPATCHED' | 'ACKNOWLEDGED' | 'VERIFIED' | 'REJECTED' | 'UNCERTAIN' | 'CANCELLED'
const stageLabel: Record<Stage, string> = {
  PREPARED: 'Preparado', DISPATCHED: 'Enviado al simulador', ACKNOWLEDGED: 'Confirmado por el simulador',
  VERIFIED: 'Verificado en consulta', REJECTED: 'Rechazado', UNCERTAIN: 'Resultado incierto', CANCELLED: 'Cancelado',
}
type Operation = {
  id: string; stage: Stage; snapshot: Omit<RetiroSnapshot, 'assignments'> & {
    assignments: { party: string; action: string }[]
  }; createdAt: string; events: { stage: Stage; evidence: string | null }[]
}
type History = { refreshedAt: string; operations: Operation[]; unsettled: Operation | null }

async function simulationApi<T>(operation?: RetiroSimulationRequest): Promise<T> {
  const response = await fetch('/api/ojv/retiro-simulation', operation ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(operation),
  } : { cache: 'no-store' })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result?.ok) throw new Error(result?.error?.message || 'No se pudo consultar la simulación.')
  return result.data
}

function displayTime(value: string) {
  return new Intl.DateTimeFormat('es-CL', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
}

function RetiroEstimate({ portalDate }: { portalDate: string }) {
  const estimate = estimatedRetiroDate(portalDate)
  return estimate && <p className="text-sm text-slate-600">
    Vencimiento estimado · {estimate} · Hora sin informar. Cálculo de 14 días desde la fecha OJV.
  </p>
}

function RetiroSimulation({ snapshot, busy, run, history }: {
  snapshot: RetiroSnapshot | null
  busy: boolean
  run: (operation?: RetiroSimulationRequest) => Promise<void>
  history: History | null
}) {
  const [review, setReview] = useState<{ id: string; context: string; snapshot: RetiroSnapshot } | null>(null)
  return <section className={panel} aria-label="Retiro simulado">
    {review ? <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
      <h4 className="font-semibold">Confirmar retiro simulado</h4>
      <p>{review.snapshot.rit} · {review.snapshot.court} · {review.snapshot.book}</p>
      <ul className="list-disc pl-5">
        {review.snapshot.assignments.map(row => <li key={row.row}>{row.party} · {row.action}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={busy} onClick={() => setReview(null)}>Cancelar</button>
        <button className={primary} disabled={busy || !!history?.unsettled} onClick={() => {
          setReview(null)
          void run({ action: 'prepare', ...review })
        }}>Confirmar simulación</button>
      </div>
    </div> : <button className={primary} disabled={!snapshot || busy || !!history?.unsettled} onClick={() => {
      if (snapshot) setReview({ id: crypto.randomUUID(), context: crypto.randomUUID(), snapshot })
    }}>Revisar retiro simulado</button>}
  </section>
}
function match(options:Options, name='') {
  const found=options.filter(o=>normalize(o.label)===normalize(name))
  return found.length===1 ? found[0].id : ''
}
function Select({title,options,value,set,blank='Seleccionar'}:{
  title:string;options:Options;value:string;set:(s:string)=>void;blank?:string
}) {
  return <label className="block min-w-0 text-sm font-medium">{title}
    <select className={input} value={value} onChange={e=>set(e.target.value)}>
      <option value="" disabled={blank==='Seleccionar'}>{blank}</option>
      {options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  </label>
}

function Preparation({data,run,simulation,live}:{data:CaseResult;run:(r:Request)=>void; simulation?: {
  busy: boolean; run: (request?: RetiroSimulationRequest) => Promise<void>; history: History | null
}; live?: { corteId: string; tribunalId: string; desktop: boolean; submit: (snapshot: RetiroLiveSnapshot) => void }}) {
  const [choices,set]=useState<Record<string,string>>({})
  const [highlight,toggle]=useState(true)
  const [reviewKey,setReviewKey]=useState('')
  const selected=selectedActions(data,choices)
  const book = data.books.find(item => item.id === data.selected)?.label
  const snapshot: RetiroSnapshot | null = book && selected.length ? {
    matter: 'Civil', rit: data.rit, court: data.court, book, portalDate: data.opened,
    assignments: selected.map(row => ({ row: row.id, party: row.name, action: row.action })),
  } : null
  const liveSnapshot = live && snapshot ? { ...snapshot, corteId: live.corteId, tribunalId: live.tribunalId } : null
  const reviewing = !!liveSnapshot && JSON.stringify(liveSnapshot) === reviewKey
  return <div className="space-y-4">
    {data.warning && <p className="rounded-lg bg-amber-50 p-3 text-amber-950">{data.warning}</p>}
    {data.expand && <button className={button} onClick={()=>run({op:'history',id:data.expand!})}>Ver retiros</button>}
    {!!data.history.length && <details open className={panel}><summary>Retiros informados por OJV</summary>
      {data.history.map((group,i)=><p key={i} className="whitespace-pre-line border-t pt-2">{group}</p>)}</details>}
    <h3 className="text-lg font-semibold">{data.rit} · {data.caption}</h3>
    <p>{data.court} · RUC {data.ruc || 'sin informar'} · Fecha de retiro {data.opened || 'sin informar'}</p>
    <Select title="Cuaderno · cambiarlo descarta la selección local" options={data.books} value={data.selected} set={id=>run({op:'book',id})}/>
    <label><input type="checkbox" checked={highlight} onChange={e=>toggle(e.target.checked)}/> Destacar demandados</label>
    {!data.parties.length && <p>No se pudieron identificar litigantes con opciones disponibles.</p>}
    {data.parties.map(p=><div key={p.id} className={panel+(highlight && /^DDO\b/i.test(p.name)?' bg-teal-50':'')}>
      {p.choices.length ? <Select title={p.name} options={p.choices} value={choices[p.id] || ''} blank="Sin seleccionar"
        set={value=>set(old=>({...old,[p.id]:value}))}/> : <p>{p.name} · Opciones no disponibles</p>}
    </div>)}
    <section className={panel} aria-live="polite">
      <h3 className="font-semibold">Revisión local · {selected.length} seleccionados</h3>
      {selected.map(p=><p key={p.id}>{p.name} · {p.action}</p>)}
      {!selected.length && <p>Selecciona al menos una actuación para revisarla.</p>}
      <button className={button} disabled={!selected.length} onClick={()=>set({})}>Limpiar selección</button>
      {simulation && (!snapshot || isSyntheticRetiro(snapshot)) ? <RetiroSimulation key={JSON.stringify(snapshot)}
        snapshot={snapshot} busy={simulation.busy} run={simulation.run} history={simulation.history}/>
        : live && liveSnapshot ? reviewing ? <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4">
          <h4 className="font-semibold">Confirmar retiro en OJV</h4>
          <p>{liveSnapshot.rit} · {liveSnapshot.court} · {liveSnapshot.book}</p>
          <p>{live.desktop
            ? 'Notifica IA guardará las actuaciones y confirmará el retiro en la pestaña de OJV con el asistente de Windows.'
            : 'La extensión guardará las actuaciones y abrirá el diálogo de OJV. Confirma el retiro en la pestaña de OJV.'}</p>
          <div className="flex flex-wrap gap-2">
            <button className={button} onClick={() => setReviewKey('')}>Cancelar</button>
            <button className={primary} onClick={() => { setReviewKey(''); live.submit(liveSnapshot) }}>
              {live.desktop ? 'Confirmar retiro en Notifica IA' : 'Preparar retiro en OJV'}
            </button>
          </div>
        </div> : <button className={primary} onClick={() => setReviewKey(JSON.stringify(liveSnapshot))}>Revisar envío a OJV</button>
        : <p className="text-sm">La selección se mantiene en esta vista como borrador local.</p>}
    </section>
  </div>
}

type Catalog = Extract<Result,{kind:'catalog'}>
type Events = Extract<Result,{kind:'events'}>
export default function OjvPilot({config,scope,demoRuntime,retiro,retiroMode}:{
  config:OjvBrowserConfig|null;scope?:CaseScope;demoRuntime:ReturnType<typeof createDemo>|null;retiro:boolean;retiroMode?:'assisted'|'desktop'|null
}) {
  const demo = !!demoRuntime
  const [catalog,setCatalog]=useState<Catalog>({kind:'catalog',courts:[],tribunals:[]})
  const [court,setCourt]=useState('')
  const [tribunal,setTribunal]=useState('')
  const [rit,setRit]=useState(scope?.numero || (demo?'C-77-2099':''))
  const [dates,setDates]=useState(false)
  const [from,start]=useState('')
  const [to,end]=useState('')
  const [status,setStatus]=useState<'Pendientes'|'Realizadas'>('Pendientes')
  const [data,show]=useState<Result|null>(null)
  const [lastListRead,setLastListRead]=useState('')
  const [events,setEvents]=useState<Record<string,Events>>({})
  const [error,report]=useState('')
  const [busy,wait]=useState(false)
  const [simulationBusy,setSimulationBusy]=useState(false)
  const [operationHistory,setOperationHistory]=useState<History|null>(null)
  const [operationMessage,setOperationMessage]=useState('')
  const [liveMessage,setLiveMessage]=useState('')
  const operationLock=useRef(false)
  const simulation = demo && retiro && durableSimulation
  const lock=useRef(false)
  const scroll=useRef(0)
  const firstPage=useRef<string | undefined>(undefined)
  const screen=retiro?'retiro':'devolucion'
  async function submitLive(snapshot: RetiroLiveSnapshot) {
    if (!config || !retiroMode || operationLock.current) return
    operationLock.current = true
    setSimulationBusy(true)
    setLiveMessage('Preparando las actuaciones revisadas en OJV.')
    try {
      const result = await submitReviewedRetiro(snapshot, config, () => {
        setLiveMessage('El retiro está listo. En la pestaña de OJV, pulsa el botón azul Retirar del diálogo de confirmación.')
      })
      setLiveMessage(result.outcome === 'acknowledged'
        ? result.pendingVerified ? 'OJV confirmó el retiro. El registro coincide en Pendientes.'
          : result.pendingVerified === false ? 'OJV confirmó el retiro. No se pudo verificar el registro en Pendientes.'
          : 'OJV confirmó el retiro. Verifica el registro en Pendientes.'
        : `${retiroFailureLabel[result.failedStep]} Verifica OJV antes de reintentar.`)
      show(null)
    } catch (failure) {
      setLiveMessage(failure instanceof Error && failure.name !== 'ZodError' ? failure.message : 'El retiro no pudo autorizarse.')
      show(null)
    } finally {
      operationLock.current = false
      setSimulationBusy(false)
    }
  }
  async function runSimulation(operation?: RetiroSimulationRequest) {
    if (operationLock.current) return
    operationLock.current = true
    setSimulationBusy(true)
    setOperationMessage('')
    let dispatchRequested = false
    try {
      if (operation?.action === 'prepare') {
        const { id, context, snapshot } = operation
        const { authorization } = await simulationApi<{ authorization: string }>(operation)
        dispatchRequested = true
        await simulationApi({ action: 'claim', id, context, snapshot, authorization })
        await simulationApi({ action: 'observe', id, context, result: 'acknowledged' })
        const result = await simulationApi<Operation>({ action: 'reconcile', id })
        setOperationMessage(stageLabel[result.stage])
      } else if (operation?.action === 'reconcile' || operation?.action === 'cancel') {
        const result = await simulationApi<Operation>(operation)
        setOperationMessage(stageLabel[result.stage])
      }
    } catch (error) {
      setOperationMessage(dispatchRequested
        ? 'Resultado por confirmar. Consulta el historial antes de crear otro intento.'
        : error instanceof Error ? error.message : 'La simulación no está disponible.')
    }
    try {
      setOperationHistory(await simulationApi<History>())
    } catch (error) {
      setOperationMessage(old => old || (error instanceof Error ? error.message : 'Historial no disponible.'))
    } finally {
      operationLock.current = false
      setSimulationBusy(false)
    }
  }
  function reset(){show(null);setEvents({});report('')}
  async function read(request:Request) {
    const parsed=pilotRequest.safeParse(request)
    if (!parsed.success) throw new Error('Revisa el tribunal, el rol o el intervalo de fechas.')
    if (demoRuntime) return pilotResult.parse(await demoRuntime(parsed.data))
    if (!config) throw new Error('Vincula la extensión primero.')
    return pilotResult.parse(await requestOjvBrowser({action:'pilot',protocol:2,request:parsed.data},config))
  }
  async function run(request:Request) {
    if (lock.current) return
    lock.current=true
    wait(true);report('')
    if (request.op==='detail') scroll.current=window.scrollY
    if (request.op==='mobile') setEvents(old=>Object.fromEntries(Object.entries(old).filter(([key])=>key!==request.id)))
    else if (request.op!=='history') reset()
    try {
      if (firstPage.current && (request.op==='returns' || request.op==='catalog')) {
        const id=firstPage.current
        firstPage.current=undefined
        const initial=await read({op:'page',id})
        if (initial.kind!=='list' || initial.page!=='1') {
          throw new Error('Abre de nuevo Devolución de Actuación en OJV y repite la consulta.')
        }
      }
      let result=await read(request)
      if (result.kind==='list') {
        firstPage.current=firstPageHandle(result)
        setLastListRead(new Date().toISOString())
      }
      if (result.kind==='detail') firstPage.current=undefined
      if (result.kind==='catalog') {
        const code=request.op==='catalog' && request.court || (demo?result.courts[0]?.id:match(result.courts,scope?.corte))
        if (code && !result.tribunals.length) result=await read({op:'catalog',screen,court:code})
        if (result.kind!=='catalog') throw new Error('Catálogo incompatible.')
        setCourt(code || '');setCatalog(result)
        setTribunal(demo?result.tribunals[0]?.id || '':match(result.tribunals,scope?.tribunal))
      } else if (result.kind==='history' && data?.kind==='case') {
        show({...data,history:result.groups,expand:null})
      } else if (result.kind==='events' && request.op==='mobile') {
        const value=result
        setEvents(old=>({...old,[request.id]:value}))
      } else {
        show(result)
        if (request.op==='back') requestAnimationFrame(()=>window.scrollTo(0,scroll.current))
      }
    } catch(e) {
      report(e instanceof Error && e.name!=='ZodError'?e.message:'Respuesta incompatible. Vuelve a consultar en OJV.')
    } finally {lock.current=false;wait(false)}
  }
  function search() {
    const parts=parseOjvCaseNumber(rit.trim().replace(/-([a-z])$/i,''))
    const key={letter:parts?.book || '',number:parts?.rol || '',year:parts?.year || ''}
    if (scope?.tribunal && !demo && match(catalog.tribunals,scope.tribunal)!==tribunal) {
      report('El tribunal no coincide con el rol. Verifica la causa desde la búsqueda general.')
      return
    }
    void run(retiro?{op:'lookup',court,tribunal,rit:key}:{op:'returns',court,tribunal,status,query:dates?{from,to}:key})
  }
  if (scope?.materia && normalize(scope.materia)!=='civil') return <p>El piloto solo admite causas civiles.</p>
  return <fieldset disabled={busy || simulationBusy} aria-busy={busy || simulationBusy} className="min-w-0 space-y-5">
    {data?.kind!=='detail' && <>
      <p className="text-sm text-slate-600">{demo?'Ejemplo por fecha disponible el 19/11/2099.':'Usa una pestaña OJV exclusiva, sin trabajo pendiente. Abre Receptor → '+(retiro?'Retiro':'Devolución')+' de Actuación y muestra los filtros. Mantén esa vista abierta.'}</p>
      <button className={button} onClick={()=>{setCourt('');setTribunal('');setCatalog({kind:'catalog',courts:[],tribunals:[]});void run({op:'catalog',screen})}}>Cargar tribunales civiles</button>
      {!!catalog.courts.length && <div className={panel}>
        <div className="grid gap-4 md:grid-cols-2">
          <Select title="Corte" options={catalog.courts} value={court} set={code=>{setCourt(code);setTribunal('');setCatalog({...catalog,tribunals:[]});void run({op:'catalog',screen,court:code})}}/>
          <Select title="Tribunal" options={catalog.tribunals} value={tribunal} set={v=>{reset();setTribunal(v)}}/>
          {!retiro && <label>Estado<select className={input} value={status} onChange={e=>{reset();setStatus(e.target.value==='Realizadas'?'Realizadas':'Pendientes')}}><option>Pendientes</option><option>Realizadas</option></select></label>}
          {!retiro && !scope && <label>Buscar por<select className={input} value={dates?'Fecha':'RIT'} onChange={e=>{reset();setDates(e.target.value==='Fecha')}}><option>RIT</option><option>Fecha</option></select></label>}
          {dates ? <>
            <label>Desde<input type="date" className={input} value={from} onChange={e=>{reset();start(e.target.value)}}/></label>
            <label>Hasta<input type="date" className={input} value={to} onChange={e=>{reset();end(e.target.value)}}/></label>
          </> : <label>RIT<input className={input} placeholder="C-123-2026" readOnly={!!scope} value={rit} onChange={e=>{reset();setRit(e.target.value)}}/></label>}
        </div>
        <button className={primary} disabled={!tribunal} onClick={search}>Consultar</button>{' '}
        <button className={button} onClick={()=>{reset();setRit(scope?.numero || '');start('');end('');setStatus('Pendientes');setDates(false)}}>Limpiar</button>
      </div>}
    </>}
    {busy && <p role="status">Consultando…</p>}
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-900">{error}</p>}
    {liveMessage && <p role="status">{liveMessage}</p>}
    {data?.kind==='case' && <Preparation key={data.selected} data={data} run={run}
      simulation={simulation ? { busy: simulationBusy, run: runSimulation, history: operationHistory } : undefined}
      live={retiroMode && !demo ? { corteId: court, tribunalId: tribunal, desktop: retiroMode === 'desktop', submit: snapshot => void submitLive(snapshot) } : undefined}/>}
    {simulation && <section className={panel} aria-label="Historial de retiros simulados">
      <h3 className="font-semibold">Historial de retiros simulados</h3>
      <button className={button} onClick={() => void runSimulation()}>Actualizar historial</button>
      {operationMessage && <p role="status">{operationMessage}</p>}
      {operationHistory && <>
        <p className="text-sm text-slate-600">Actualizado · {displayTime(operationHistory.refreshedAt)}</p>
        {operationHistory.unsettled && <p className="rounded-lg bg-amber-50 p-3">Hay un intento por conciliar.</p>}
        {!operationHistory.operations.length && <p>Sin retiros simulados.</p>}
        {Array.from(new Map([...(operationHistory.unsettled ? [operationHistory.unsettled] : []),
          ...operationHistory.operations].map(item => [item.id, item])).values()).map(item =>
          <article key={item.id} className="space-y-2 border-t border-slate-200 pt-3">
            <h4 className="font-medium">{item.snapshot.rit} · {item.snapshot.book} · {stageLabel[item.stage]}</h4>
            <p className="text-sm">{displayTime(item.createdAt)}</p>
            <ul className="list-disc pl-5">
              {item.snapshot.assignments.map((row, index) => <li key={index}>{row.party} · {row.action}</li>)}
            </ul>
            {item.events.filter(event => event.evidence).map(event => <p key={event.stage}>{event.evidence}</p>)}
            {(['DISPATCHED','ACKNOWLEDGED','UNCERTAIN'] as Stage[]).includes(item.stage) && <button className={button}
              onClick={() => void runSimulation({ action: 'reconcile', id: item.id })}>Conciliar resultado</button>}
            {item.stage === 'PREPARED' && <button className={button}
              onClick={() => void runSimulation({ action: 'cancel', id: item.id })}>Cancelar intento</button>}
          </article>)}
      </>}
    </section>}
    {data?.kind==='list' && <>
      <h3 className="font-semibold">Lista de retiros · {status} · Página {data.page || '1'} · {data.rows.length} registros</h3>
      {lastListRead && <p className="text-sm text-slate-600">Consulta actualizada · {displayTime(lastListRead)}</p>}
      {!data.rows.length && <p>OJV no informa registros para estos filtros.</p>}
      {data.rows.map((r,i)=><article key={r.id} className={panel}>
        <h4 className="font-semibold">{i+1}. {r.rit} · {r.book}</h4>
        <p>{r.court} · {r.caption}</p><p>Fecha de retiro · {r.opened}</p>
        {status === 'Pendientes' && <RetiroEstimate portalDate={r.opened}/>}
        <div className="flex flex-wrap gap-2">
          <button className={primary} onClick={()=>run({op:'detail',id:r.id})}>Ver detalle</button>
          {r.mobile?<button className={button} onClick={()=>run({op:'mobile',id:r.id})}>{events[r.id]?'Actualizar':'Consultar'} información móvil</button>:<span>Información móvil no disponible</span>}
        </div>
        {events[r.id]?.events.map((event,j)=><div key={j} className="border-t pt-2">
          <strong>Fecha y hora de georreferenciación · {event.created}</strong>
          <p>OJV · APP · Fecha Creación · {event.cause} · RUC {event.ruc} · Retiro {event.opened}</p>
        </div>)}
        {events[r.id]?.events.length===0 && <p>OJV no muestra eventos móviles.</p>}
      </article>)}
      <nav aria-label="Páginas de retiros" className="flex flex-wrap gap-2">{data.pages.map(page=><button className={button} key={page.id} onClick={()=>run({op:'page',id:page.id})}>{page.label}</button>)}</nav>
      {demoRuntime?.devolucion && !dates && rit.trim().toUpperCase() === 'C-77-2099' &&
        demoRuntime.devolucion.eliminated().map((id, index) =>
          <button className={button} key={id} onClick={() => void run({op:'detail',id})}>
            Ver retiro eliminado en la simulación {index + 1}
          </button>)}
    </>}
    {data?.kind==='detail' && <>
      <button className={button} onClick={()=>run({op:'back',id:data.back})}>Volver a la lista</button>
      <h3 className="font-semibold">{data.record.rit} · {data.record.book}</h3>
      <p>{data.record.court} · {data.record.caption} · Retiro {data.record.opened}</p>
      {demoRuntime?.devolucion && data.record.rit === 'C-77-2099' ?
        <OjvDevolucionSimulation key={data.record.id} store={demoRuntime.devolucion} target={data.record}/> :
        data.rows.map((row,i)=><article key={i} className={panel}>
        <strong>{row.action} · {row.party}</strong>
        <p>Fecha de diligencia · {row.diligence || 'Sin informar'}</p>
        <p>Estado mostrado por OJV · {row.current || 'No disponible'}</p>
        {!!row.outcomes.length && <details><summary>Opciones de notificación</summary>{row.outcomes.map(o=><p key={o.id}>{o.label}</p>)}</details>}
        <p>Documento de notificación · {row.attachment || 'No verificable en esta vista'}</p>
        <p>Documento de actuación · {row.document?'Visible en OJV':'No disponible'}</p>
        <p>Mapa móvil · {row.mobile?'Disponible en OJV':'No informado'}</p>
      </article>)}
    </>}
  </fieldset>
}
