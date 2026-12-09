'use client'

import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

import RolHeader from './RolHeader'
import Workspace from '@/components/OjvWorkspace'
import RolTabs from './RolTabs'
import OjvCasePanel from '../documentos/OjvCasePanel'
import OjvBrowserPanel from '../documentos/OjvBrowserPanel'
import { mockCaseNumber } from '@/lib/ojv/case'
import type { OjvBrowserConfig } from '@/lib/ojv/browser-protocol'
import { useRolData, useRolHeaderData } from '@/lib/hooks/useRolWorkspace'
import { rememberRecentRole } from '@/lib/client/recentRoles'
import { useOfficeCacheContext } from '@/lib/cache/officeCacheContext'

type RolTabKey = 'resumen' | 'diligencias' | 'documentos' | 'notas' | 'historial'

interface RolWorkspaceClientProps {
  rolId: string
  ojvMockEnabled: boolean
  ojvBrowserConfig: OjvBrowserConfig | null
}

export default function RolWorkspaceClient({ rolId, ojvMockEnabled, ojvBrowserConfig }: RolWorkspaceClientProps) {
  const { userId, officeId } = useOfficeCacheContext()
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const requestedTab = searchParams.get('tab') as RolTabKey | null
  const validTab = requestedTab && ['resumen', 'diligencias', 'documentos', 'notas', 'historial'].includes(requestedTab) ? requestedTab : 'resumen'
  const [activeTab, setActiveTab] = useState<RolTabKey>(validTab)
  const { data: headerData, isLoading: isHeaderLoading, isError: isHeaderError, error: headerError } = useRolHeaderData(rolId)
  const isResumenTab = activeTab === 'resumen'
  const { data: rolData, isLoading: isRolLoading, isError: isRolError, error: rolError } = useRolData(rolId, isResumenTab)

  useEffect(() => setActiveTab(validTab), [validTab])
  useEffect(() => {
    if (!headerData) return
    rememberRecentRole({ userId, officeId }, { id: rolId, rol: headerData.rol.numero, tribunal: headerData.tribunal?.nombre || 'Sin tribunal', caratula: '' })
  }, [headerData, rolId, userId, officeId])

  const changeTab = (tab: RolTabKey) => {
    setActiveTab(tab)
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', tab)
    if (tab !== 'diligencias') { params.delete('diligenciaId'); params.delete('notificacionId'); params.delete('step') }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }
  const activeOjvConfig = ojvMockEnabled && headerData?.rol?.numero.trim().toUpperCase() === mockCaseNumber
    ? null : ojvBrowserConfig

  const ActiveTabComponent = useMemo(() => {
    switch (activeTab) {
      case 'resumen':
        return require('../resumen/RolOverview').default
      case 'diligencias':
        return require('../diligencias/DiligenciasTable').default
      case 'documentos':
        return require('../documentos/DocumentoList').default
      case 'notas':
        return require('../notas/NotaList').default
      case 'historial':
        return require('../historial/RolTimeline').default
      default:
        return null
    }
  }, [activeTab])

  return (
    <div className="min-h-screen bg-transparent">
      <RolHeader data={headerData} isLoading={isHeaderLoading} />
      <div className="mx-auto max-w-7xl">
        <RolTabs activeTab={activeTab} onTabChange={changeTab} />
      </div>
      <main className="page-frame pb-10">
        {searchParams.get('fromRuta') === '1' && (
          <a href="/ruta-del-dia" className="mb-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 text-sm font-semibold text-teal-950 hover:bg-teal-100">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Volver a Ruta del día
          </a>
        )}
        <div className="app-section px-6 py-6">
          <div className="mb-5 text-sm text-slate-500">
            Trabajando en el ROL{' '}
            <span className="font-semibold text-slate-700">
              {headerData?.rol?.numero ?? rolId}
            </span>
          </div>
          {isHeaderError && (
            <div className="mb-5 rounded-[24px] border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              Error al cargar datos del ROL: {headerError?.message ?? 'intenta nuevamente mas tarde.'}
            </div>
          )}
          {isResumenTab && isRolError && (
            <div className="mb-5 rounded-[24px] border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              Error al cargar el resumen del ROL: {rolError?.message ?? 'intenta nuevamente mas tarde.'}
            </div>
          )}
          {activeTab === 'documentos' && headerData && process.env.NEXT_PUBLIC_OJV_WORKSPACE === 'true' ? (
            <Workspace key={rolId} config={activeOjvConfig} scope={{
              numero: headerData.rol.numero, tribunal: headerData.tribunal?.nombre ?? '',
              materia: headerData.rol.competencia ?? '', corte: headerData.rol.corte ?? '',
            }}>{documents()}</Workspace>
          ) : documents()}
        </div>
      </main>
    </div>
  )

  function documents() {
    return <>
          {activeOjvConfig && activeTab === 'documentos' && headerData && (
            <OjvBrowserPanel
              key={rolId}
              config={activeOjvConfig}
              caseNumber={headerData.rol.numero}
              savedCompetencia={headerData.rol.competencia}
              savedCourt={headerData.rol.corte}
              tribunalName={headerData.tribunal?.nombre ?? ''}
            />
          )}
          {ojvMockEnabled && !activeOjvConfig && activeTab === 'documentos' && headerData && (
            <OjvCasePanel
              key={rolId}
              rolId={rolId}
              caseNumber={headerData.rol.numero}
              tribunal={headerData.tribunal?.nombre ?? ''}
            />
          )}
          {ActiveTabComponent && (
            <ActiveTabComponent
              rolId={rolId}
              rolData={rolData}
              isRolLoading={isResumenTab ? isRolLoading : false}
              isRolError={isResumenTab ? isRolError : false}
              rolEstado={headerData?.rol?.estado}
              rolNumero={headerData?.rol?.numero}
            />
          )}
    </>
  }
}
