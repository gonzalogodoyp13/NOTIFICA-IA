import { getOjvAutofillModel, getOjvBrowserConfig } from '@/lib/ojv/browser-config'
import NuevaDemandaForm from './NuevaDemandaForm'

export default function NuevaDemandaPage({ searchParams }: { searchParams: Promise<{ rol?: string }> }) {
  return (
    <NuevaDemandaForm
      searchParams={searchParams}
      ojvConfig={getOjvBrowserConfig()}
      aiConfigured={Boolean(getOjvAutofillModel())}
    />
  )
}
