'use client'

import { useState, type FormEvent } from 'react'

import fixture from '@/lib/ojv/mock-credentials.json'
import { useOjvConnection, useOjvConnectionAction } from '@/lib/ojv/use-connection'

const primary = 'min-h-11 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50'
const secondary = 'min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50'
const field = 'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900'

export default function OjvConnectionSettings() {
  const connection = useOjvConnection()
  const change = useOjvConnectionAction()
  const [editing, setEditing] = useState(false)
  const [rut, setRut] = useState('')
  const [password, setPassword] = useState('')
  const [expired, setExpired] = useState(false)
  const [saveError, setSaveError] = useState('')
  const status = connection.data?.status
  const hasAccount = Boolean(connection.data?.maskedRut)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaveError('')
    try {
      await change.mutateAsync({ action: 'save', rut, password })
      setEditing(false)
      setExpired(false)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'No se pudieron verificar las credenciales.')
    } finally {
      setPassword('')
      change.reset()
    }
  }

  async function expire() {
    setExpired(false)
    try {
      await change.mutateAsync({ action: 'expire' })
      setExpired(true)
    } catch { /* The request error is shown below. */ }
  }

  return (
    <section className="app-section max-w-2xl space-y-5 p-5 sm:p-7" aria-labelledby="ojv-setup">
      <h2 id="ojv-setup" className="text-xl font-semibold text-slate-950">Clave Poder Judicial de prueba</h2>
      <p className="text-sm text-slate-700">
        Usa el RUT <strong>{fixture.rut}</strong> y la contraseña <strong>{fixture.password}</strong>.
        La cuenta de prueba se guarda cifrada y se conecta automáticamente cuando ingresas a Notifica IA.
      </p>
      <div role="status" className="rounded-lg bg-slate-50 p-3 text-sm text-slate-800">
        {connection.isFetching ? 'Conectando con OJV…' :
          status === 'connected' ? `OJV conectado · RUT ${connection.data?.maskedRut}` :
          status === 'rejected' ? 'OJV rechazó las credenciales guardadas.' :
          status === 'unavailable' || connection.isError ? 'OJV de prueba no está disponible en este momento.' :
          'Sin conexión OJV.'}
      </div>
      {(saveError || change.error || expired) && (
        <p role={saveError || change.error ? 'alert' : 'status'} className="text-sm text-slate-800">
          {saveError || change.error?.message || 'Sesión expirada en el simulador. Busca una causa o abre un PDF para probar la reconexión.'}
        </p>
      )}
      {(!hasAccount || editing) && !connection.isPending && (
        <form onSubmit={save} autoComplete="off" className="space-y-4 border-t border-slate-200 pt-4">
          <label className="block space-y-1 text-sm font-medium">
            <span>RUT sin dígito verificador</span>
            <input value={rut} onChange={event => setRut(event.target.value)} inputMode="numeric"
              pattern="[0-9]{7,8}" required className={field} />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            <span>Contraseña de prueba</span>
            <input type="password" value={password} onChange={event => setPassword(event.target.value)}
              autoComplete="new-password" maxLength={80} required className={field} />
          </label>
          <button type="submit" className={primary} disabled={change.isPending}>Verificar y guardar</button>
        </form>
      )}
      <div className="flex flex-wrap gap-2">
        {hasAccount && !editing && (
          <button type="button" className={secondary} disabled={change.isPending} onClick={() => {
            change.reset()
            setEditing(true)
          }}>Actualizar credenciales</button>
        )}
        {(status === 'unavailable' || connection.isError) && (
          <button type="button" className={secondary} disabled={connection.isFetching} onClick={() => void connection.refetch()}>
            Reintentar conexión
          </button>
        )}
        {hasAccount && (
          <button type="button" className={secondary} disabled={change.isPending} onClick={() => {
            change.mutate({ action: 'remove' }, { onSuccess: () => {
              setEditing(false)
              setExpired(false)
              setRut('')
              setPassword('')
            } })
          }}>Eliminar conexión</button>
        )}
        {status === 'connected' && (
          <button type="button" className={secondary} disabled={change.isPending} onClick={() => void expire()}>
            Simular expiración
          </button>
        )}
      </div>
    </section>
  )
}
