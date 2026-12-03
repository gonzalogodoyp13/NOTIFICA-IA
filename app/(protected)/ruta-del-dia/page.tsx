import { Suspense } from 'react'
import { ArrowLeft, Route } from 'lucide-react'
import Link from 'next/link'
import { getCachedAuthenticatedUser } from '@/lib/auth-server'
import FieldRouteView from './FieldRouteView'
import { getStaticMapConfig } from '@/lib/ruta-del-dia/routeMap'
import { getFieldRoute } from '@/lib/ruta-del-dia/fieldService'
import { santiagoDateKey } from '@/lib/dashboard/time'
import { getDailyRoute, getRouteOffice } from '@/lib/ruta-del-dia/planService'
import RoutePlanner from './RoutePlanner'
import { loadVisitGroups } from '@/lib/ruta-del-dia/service'
import VisitPicker from './VisitPicker'

export const dynamic = 'force-dynamic'

async function RouteContent({ editing }: { editing: boolean }) {
  const user = await getCachedAuthenticatedUser()
  const date = santiagoDateKey()
  const saved = await getDailyRoute(user, date)
  if (saved && !editing) return <FieldRouteView route={await getFieldRoute(user, saved)} />

  const [office, groups] = await Promise.all([
    getRouteOffice(user),
    saved ? Promise.resolve([]) : loadVisitGroups(user.officeId),
  ])
  const context = { date, office, staticMapEnabled: !!getStaticMapConfig() }
  if (saved) return <RoutePlanner context={context} saved={saved} />
  return <VisitPicker groups={groups} planningContext={context} />
}

export default async function RutaDelDiaPage({ searchParams }: { searchParams: Promise<{ modo?: string }> }) {
  const { modo } = await searchParams
  return (
    <div className="min-h-screen bg-gradient-to-b from-teal-50/60 via-slate-50 to-slate-100/80">
      <div className="page-frame page-stack space-y-6 !pt-12">
        <header className="relative overflow-hidden rounded-[28px] border border-slate-800 bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 p-6 text-white shadow-lg shadow-slate-900/10 sm:p-8">
          <div className="soft-grid pointer-events-none absolute inset-0 opacity-30" />
          <div className="relative">
            <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-sm text-sm font-medium text-teal-200 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-200">
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              Volver al panel
            </Link>
            <div className="mt-6 flex items-center gap-4">
              <div className="hidden rounded-2xl border border-teal-200/20 bg-teal-300/10 p-3 text-teal-200 sm:block">
                <Route aria-hidden="true" className="h-6 w-6" />
              </div>
              <div>
                <h1 className="hero-display text-3xl font-semibold tracking-tight sm:text-4xl">Ruta del día</h1>
                <p className="mt-2 text-sm text-slate-300 sm:text-base">Organiza las visitas que harás en terreno.</p>
              </div>
            </div>
          </div>
        </header>

        <Suspense fallback={<p role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Cargando visitas pendientes…</p>}>
          <RouteContent editing={modo === 'plan'} />
        </Suspense>
      </div>
    </div>
  )
}
