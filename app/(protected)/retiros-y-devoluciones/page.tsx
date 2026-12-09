import { notFound } from 'next/navigation'
import Workspace from '@/components/OjvWorkspace'
import { getOjvBrowserConfig } from '@/lib/ojv/browser-config'

export default function Page() {
  if (process.env.NEXT_PUBLIC_OJV_WORKSPACE !== 'true') notFound()
  return <div className="page-frame py-8">
    <h1 className="mb-6 text-2xl font-semibold">Retiros y Devoluciones</h1>
    <Workspace config={getOjvBrowserConfig()} />
  </div>
}
