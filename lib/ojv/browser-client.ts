'use client'

import { appOrigin, browserBridge, ojvIntakePath, type OjvBrowserAction, type OjvBrowserConfig } from './browser-protocol'

type ExtensionReply<T> = { ok: true; value: T } | { ok: false; code: string; message: string }
type ExtensionRuntime = {
  lastError?: { message?: string }
  sendMessage<T>(
    extensionId: string,
    message: { bridge: string; action: OjvBrowserAction },
    respond: (response?: ExtensionReply<T>) => void,
  ): void
}

export class OjvBrowserError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
  }
}

export function requestOjvBrowser<T>(action: OjvBrowserAction, config: OjvBrowserConfig): Promise<T> {
  if (window.location.origin !== config.origin) {
    return Promise.reject(new OjvBrowserError('origin', `Abre Notifica IA en ${config.origin} para conectar OJV.`))
  }
  const runtime = (window as Window & { chrome?: { runtime?: ExtensionRuntime } }).chrome?.runtime
  const version = config.origin !== appOrigin ? 'v0.5.0' : window.location.pathname === ojvIntakePath ? 'v0.4.0' : 'v0.3.0'
  const unavailable = () => new OjvBrowserError('extension', `Abre esta página en Chrome con la extensión Notifica IA · Conexión OJV ${version} o posterior habilitada.`)
  if (!runtime?.sendMessage) return Promise.reject(unavailable())

  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new OjvBrowserError('extension', 'La extensión OJV no respondió. Vuelve a comprobar la conexión.'))
    }, action.action === 'readPdf' ? 25_000 : 15_000)

    try {
      runtime.sendMessage<T>(config.extensionId, { bridge: browserBridge, action }, response => {
        window.clearTimeout(timer)
        if (runtime.lastError || !response) reject(unavailable())
        else if (response.ok) resolve(response.value)
        else reject(new OjvBrowserError(response.code, response.message))
      })
    } catch {
      window.clearTimeout(timer)
      reject(unavailable())
    }
  })
}
