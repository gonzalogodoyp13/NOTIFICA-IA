import { hasDailyRoute } from '@/lib/ruta-del-dia/planService'
import DashboardCockpit from './DashboardCockpit'
import { getCurrentUserWithOffice } from '@/lib/auth-server'

export const dynamic = 'force-dynamic'

export default async function DashboardPage() {
  const user = await getCurrentUserWithOffice()
  const hasSavedRoute = user ? await hasDailyRoute(user) : false
  return <DashboardCockpit isOfficeAdmin={!!user?.isOfficeAdmin} hasSavedRoute={hasSavedRoute} />
}
