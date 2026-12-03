'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'

export default function RouteMapPreview({ configured, request, optimizedUrl, optimizing }: {
  configured: boolean
  request: string | null
  optimizedUrl: string | null | undefined
  optimizing: boolean
}) {
  const [preview, setPreview] = useState<{ request: string; url: string | null } | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!configured || !request || optimizedUrl !== undefined || optimizing) return

    const controller = new AbortController()
    let active = true
    const timer = setTimeout(async () => {
      const deadline = setTimeout(() => controller.abort(), 11000)
      let url: string | null = null
      try {
        const response = await fetch('/api/ruta-del-dia/map-preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: request,
          signal: controller.signal,
        })
        if (response.ok) {
          const payload: { data?: { mapUrl?: string | null } } = await response.json()
          url = payload.data?.mapUrl ?? null
        }
      } catch {
        // The map is a preview and a failed request does not affect the plan.
      } finally {
        clearTimeout(deadline)
      }
      if (active) setPreview({ request, url })
    }, 850)
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [configured, request, optimizedUrl, optimizing])

  const current = preview?.request === request ? preview : null
  const imageUrl = configured && request ? (optimizedUrl === undefined ? current?.url : optimizedUrl) : null
  const hasImage = !!imageUrl && failedUrl !== imageUrl
  const loading = configured && !!request && optimizedUrl === undefined && !current

  return (
    <figure className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-sm">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-gradient-to-r from-slate-100 to-blue-50 px-4 py-3.5 sm:px-5">
        <h3 className="font-semibold text-slate-950">Recorrido</h3>
        {hasImage && <span className="rounded-full border border-blue-100 bg-white/80 px-2.5 py-1 text-xs font-medium text-blue-900">
          {optimizedUrl ? 'Orden optimizado' : 'Orden actual'}
        </span>}
      </figcaption>
      {hasImage && imageUrl ? (
        <Image
          key={imageUrl}
          src={imageUrl}
          alt="Mapa de calles con el recorrido en azul y las paradas marcadas"
          width={600}
          height={320}
          unoptimized
          referrerPolicy="strict-origin-when-cross-origin"
          className="pointer-events-none block h-auto w-full bg-slate-100"
          onError={() => setFailedUrl(imageUrl)}
        />
      ) : (
        <p role="status" className="bg-slate-50 px-4 py-6 text-sm text-slate-600 sm:px-5">
          {!configured ? 'El mapa de calles aún no está configurado.'
            : !request ? 'Confirma los puntos de salida y llegada para ver el recorrido.'
              : loading ? 'Cargando mapa del recorrido…'
                : 'No se pudo cargar el mapa del recorrido.'}
        </p>
      )}
    </figure>
  )
}
