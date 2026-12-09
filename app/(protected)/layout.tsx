// Protected layout for authenticated routes
// This layout ensures all child routes require authentication
import { redirect } from 'next/navigation'
import { AuthResolutionError, getCachedAuthenticatedUser } from '@/lib/auth-server'
import { getAbogadoAccount } from '@/lib/auth/abogadoAccount'
import { isOjvMockEnabled } from '@/lib/ojv/connector'
import { getOjvProductionRetiroPilot } from '@/lib/ojv/browser-config'
import TopBar from './_components/TopBar'
import ProtectedQueryProvider from './_components/ProtectedQueryProvider'

export const dynamic = 'force-dynamic'

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Check if user is authenticated
  let user
  try {
    user = await getCachedAuthenticatedUser()
  } catch (error) {
    if (error instanceof AuthResolutionError) {
      if (error.code === 'EMAIL_VERIFICATION_REQUIRED') redirect('/mfa')
      if (error.code === 'ACCOUNT_DISABLED') redirect('/auth/disabled')
      if (error.code === 'USER_NOT_PROVISIONED') {
        if (await getAbogadoAccount()) redirect('/abogados')
        redirect('/login?error=user_not_provisioned')
      }
      if (error.code === 'SERVICE_UNAVAILABLE') redirect('/login?error=service_unavailable')
    }
    redirect('/login?error=invalid_session')
  }

  // Render children if authenticated
  return (
    <ProtectedQueryProvider key={`${user.id}:${user.officeId}`} userId={user.id} officeId={user.officeId}
      initialCacheRevision={user.officeCacheRevision} ojvMockEnabled={isOjvMockEnabled()}>
      <TopBar showOjvWorkspace={process.env.NEXT_PUBLIC_OJV_WORKSPACE === 'true' || !!getOjvProductionRetiroPilot(user)} />
      <main>{children}</main>
    </ProtectedQueryProvider>
  )
}

