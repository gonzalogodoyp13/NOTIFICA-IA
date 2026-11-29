import Link from 'next/link'
import { notFound } from 'next/navigation'

import { isOjvMockEnabled } from '@/lib/ojv/connector'
import OjvConnectionSettings from './OjvConnectionSettings'

export default function OjvSettingsPage() {
  if (!isOjvMockEnabled()) notFound()

  return (
    <div className="page-frame page-stack">
      <header className="page-header">
        <div>
          <Link href="/ajustes" className="text-sm font-semibold text-blue-800 hover:underline">Volver a Ajustes</Link>
          <h1 className="page-title mt-2">Conexión OJV</h1>
          <p className="page-copy">Configura el inicio automático de sesión para Mi Consulta de Receptor.</p>
        </div>
      </header>
      <OjvConnectionSettings />
    </div>
  )
}
