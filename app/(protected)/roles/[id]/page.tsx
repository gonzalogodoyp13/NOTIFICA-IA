import { isOjvMockEnabled } from '@/lib/ojv/connector'
import { getCurrentUserWithOffice } from '@/lib/auth-server'
import { getOjvRoleBrowserConfig } from '@/lib/ojv/browser-config'

import RolWorkspaceClient from './_components/RolWorkspaceClient'

interface RolWorkspacePageProps {
  params: Promise<{ id: string }>
}

export default async function RolWorkspacePage(props: RolWorkspacePageProps) {
  const [params, user] = await Promise.all([props.params, getCurrentUserWithOffice()])
  return <RolWorkspaceClient rolId={params.id} ojvMockEnabled={isOjvMockEnabled()} ojvBrowserConfig={getOjvRoleBrowserConfig(user)} />
}
