'use client'

import { useState, type ReactNode } from 'react'
import { requestOjvBrowser } from '@/lib/ojv/browser-client'
import { appOrigin, type OjvBrowserConfig } from '@/lib/ojv/browser-protocol'
import { receptorChallenge, receptorProof, type receptorCheckRequest } from '@/lib/ojv/receptor-proof'
import type { z } from 'zod'

import OjvPilot from './OjvPilot'
import { createDemo } from '@/lib/ojv/pilot-demo'
import type { CaseScope as Scope } from '@/lib/ojv/workspace-fixtures'
const demo = process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_OJV_SIMULATION === 'true'
const button = 'rounded-lg border px-4 py-2 text-sm font-medium hover:border-teal-700 disabled:opacity-50'

async function requestReceptorCheck(input: z.infer<typeof receptorCheckRequest>): Promise<unknown> {
  const response = await fetch('/api/ojv/receptor-check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result?.ok) throw new Error(result?.error?.message || 'No se pudo comprobar el receptor.')
  return result.data
}

export default function Workspace({ config, scope, children }: {
  config: OjvBrowserConfig | null
  scope?: Scope
  children?: ReactNode
}) {
  const [view, select] = useState(scope ? 'Folios' : 'Retiro')
  const [demoRuntime] = useState(() => demo ? createDemo(true) : null)
  const [message, report] = useState('Si ya vinculaste esta pestaña, comprueba la conexión. Para vincularla por primera vez, pulsa Vincular pestaña aquí antes de usar el icono de OJV.')
  const [busy, wait] = useState(false)
  const [connected, ready] = useState(false)
  const [profileSupported, supportProfile] = useState(false)
  const [retiroMode, supportRetiro] = useState<'assisted' | 'desktop' | null>(null)
  const [profileMessage, reportProfile] = useState('')
  async function connect(action: 'prepare' | 'disconnect' | 'capabilities') {
    if (!config) return
    ready(false)
    supportProfile(false)
    supportRetiro(null)
    reportProfile('')
    wait(true)
    try {
      const result = await requestOjvBrowser(action === 'capabilities' ? { action:'pilotStatus', protocol: 2 } : { action }, config)
      if (action === 'capabilities') {
        const supported = !!result && typeof result === 'object' && 'protocol' in result && result.protocol === 2 &&
          'retiro' in result && result.retiro === true && 'devolucion' in result && result.devolucion === true &&
          'writes' in result && result.writes === false && 'version' in result && typeof result.version === 'string'
        ready(supported)
        supportProfile(supported && 'receptorCheck' in result && result.receptorCheck === true)
        const desktop = supported && 'retiroDesktop' in result && result.retiroDesktop === true
        const assisted = config.origin === appOrigin && supported && 'retiroAssisted' in result && result.retiroAssisted === true
        supportRetiro(desktop ? 'desktop' : assisted ? 'assisted' : null)
        report(supported ? 'Conexión comprobada · Extensión ' + result.version +
          (desktop && config.retiroDispatch ? ' · Retiro Civil con el asistente de Windows.'
            : desktop ? ' · Asistente de Windows conectado. Envío deshabilitado.'
            : assisted && config.retiroDispatch ? ' · Retiro Civil con confirmación en OJV.'
            : 'retiroDesktop' in result && !desktop ? ' · El asistente de Windows no está conectado.'
            : ' · Piloto Civil de solo lectura.')
          : 'Actualiza la extensión a 0.7.1 o posterior y recarga la pestaña OJV.')
      } else report(action === 'prepare'
        ? 'En la pestaña OJV con sesión iniciada, pulsa el icono de la extensión. Luego vuelve y comprueba la conexión.'
        : 'Pestaña desvinculada.')
    } catch (error) {
      report(error instanceof Error ? error.message : 'Error de conexión.')
    } finally { wait(false) }
  }

  async function checkReceptor() {
    if (!config?.receptorCheck || !profileSupported || !connected || busy) return
    wait(true)
    reportProfile('')
    try {
      const challenge = receptorChallenge.parse(await requestReceptorCheck({ action: 'challenge' }))
      const observed = receptorProof.parse(await requestOjvBrowser({ action: 'receptorProof', nonce: challenge.nonce }, config))
      const result = await requestReceptorCheck({ action: 'check', challenge, proof: observed.proof })
      if (!result || typeof result !== 'object' || !('match' in result) || typeof result.match !== 'boolean') {
        throw new Error('La respuesta de comprobación del receptor no es compatible.')
      }
      reportProfile(result.match
        ? 'El receptor visible en OJV coincide con la asignación de tu oficina.'
        : 'El perfil OJV no coincide con la asignación de tu oficina o la comprobación venció.')
    } catch (error) {
      reportProfile(error instanceof Error && error.name !== 'ZodError' ? error.message : 'No se pudo comprobar el receptor.')
    } finally {
      wait(false)
    }
  }
  return <section aria-label="Centro OJV">
    <div className="mb-5 flex flex-wrap gap-2">
      {(scope ? ['Folios','Retiro','Devolución'] : ['Retiro','Devolución']).map(name =>
        <button key={name} aria-pressed={view === name} onClick={() => select(name)}
          className={button + (view === name ? ' bg-teal-900 text-white' : '')}>{name}</button>)}
    </div>
    {children && <div hidden={view !== 'Folios'}>{children}</div>}
    {view !== 'Folios' && <div className="space-y-4 rounded-xl border bg-white p-5 text-slate-900">
      <h2 className="text-xl font-semibold">{view} de actuación</h2>
      {scope && <p>{[scope.numero, scope.materia, scope.corte, scope.tribunal].filter(Boolean).join(' · ')}</p>}
      {demo ? null : config ? <>
        <p role="status">{busy ? 'Comprobando…' : message}</p>
        <div className="flex flex-wrap gap-2">
          {(['prepare','capabilities','disconnect'] as const).map((action,i) =>
            <button key={action} disabled={busy} className={button} onClick={() => connect(action)}>
              {['Vincular pestaña','Comprobar conexión','Desvincular'][i]}
            </button>)}
        </div>
        {config.receptorCheck && connected && (profileSupported ? <div className="space-y-2">
          <p>En la pestaña OJV vinculada, abre Mis Datos/Clave Poder Judicial antes de comprobar el receptor.</p>
          <button className={button} disabled={busy} onClick={() => void checkReceptor()}>Comprobar receptor</button>
          {profileMessage && <p role="status">{profileMessage}</p>}
        </div> : <p>La comprobación del receptor requiere una extensión 0.7.2 o posterior preparada para esta oficina.</p>)}
      </> : <p>La conexión del navegador está deshabilitada.</p>}
      {demo && <p className="rounded-lg bg-amber-50 p-3 text-amber-950"><strong>Simulación local · Civil</strong> · Datos ficticios. Sin envío al tribunal.</p>}
      {(demo || connected) && <OjvPilot key={view} config={config}
        retiroMode={config?.retiroDispatch ? retiroMode : null} scope={scope} demoRuntime={demoRuntime} retiro={view==='Retiro'}/>}
      {!demo && !connected && <p>Comprueba la conexión para consultar. El envío está deshabilitado.</p>}
    </div>}
  </section>
}
