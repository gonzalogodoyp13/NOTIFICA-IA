import { isOjvMockEnabled } from '@/lib/ojv/connector'
import { getOjvBrowserConfig } from '@/lib/ojv/browser-config'

import RolWorkspaceClient from './_components/RolWorkspaceClient'

interface RolWorkspacePageProps {
  params: Promise<{ id: string }>
}

export default async function RolWorkspacePage(props: RolWorkspacePageProps) {
  const params = await props.params;
  return <RolWorkspaceClient rolId={params.id} ojvMockEnabled={isOjvMockEnabled()} ojvBrowserConfig={getOjvBrowserConfig()} />
}
