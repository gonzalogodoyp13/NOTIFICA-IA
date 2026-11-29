'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type ReactNode, useCallback, useMemo, useState } from 'react'
import { OfficeCacheContext } from '@/lib/cache/officeCacheContext'
import { useOjvConnection } from '@/lib/ojv/use-connection'

function OjvAutoConnect() {
  useOjvConnection()
  return null
}

export default function ProtectedQueryProvider(props: {
  userId: string
  officeId: number
  initialCacheRevision: number
  ojvMockEnabled?: boolean
  children: ReactNode
}) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false, gcTime: 30 * 60 * 1000 },
    },
  }))
  const [cacheRevision, setCacheRevision] = useState(props.initialCacheRevision)
  const advanceCacheRevision = useCallback((next: number) => setCacheRevision(current => Math.max(current, next)), [])
  const context = useMemo(() => ({ userId: props.userId, officeId: props.officeId, cacheRevision, advanceCacheRevision }), [props.userId, props.officeId, cacheRevision, advanceCacheRevision])

  return (
    <QueryClientProvider client={queryClient}>
      {props.ojvMockEnabled && <OjvAutoConnect />}
      <OfficeCacheContext.Provider value={context}>{props.children}</OfficeCacheContext.Provider>
    </QueryClientProvider>
  )
}
