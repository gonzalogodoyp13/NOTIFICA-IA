'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { OjvConnection } from './connection'

const connectionKey = ['ojv', 'connection'] as const
type Action = { action: 'connect' | 'remove' | 'expire' } | { action: 'save', rut: string, password: string }

async function requestConnection(action: Action): Promise<OjvConnection | null> {
  const response = await fetch('/api/ojv/connection', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result?.ok) {
    throw new Error(result?.error?.message ?? 'No se pudo contactar con OJV de prueba.')
  }
  if (action.action !== 'connect' && result.data?.status === 'unavailable') {
    throw new Error('OJV de prueba no está disponible en este momento.')
  }
  return result.data
}

export function useOjvConnection(enabled = true) {
  return useQuery({
    queryKey: connectionKey,
    queryFn: () => requestConnection({ action: 'connect' }),
    enabled,
    staleTime: Infinity,
    retry: false,
  })
}

export function useOjvConnectionAction() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: requestConnection,
    onSuccess: (connection, action) => {
      if (action.action !== 'expire' && connection) client.setQueryData(connectionKey, connection)
    },
  })
}
