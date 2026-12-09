'use client'

import { browserBridge, retiroPortName, type OjvBrowserAction, type OjvBrowserConfig } from './browser-protocol'

type ExtensionReply<T> = { ok: true; value: T } | { ok: false; code: string; message: string }
type ExtensionRuntime = {
  lastError?: { message?: string }
  connect?(extensionId: string, options: { name: string }): {
    onMessage: { addListener(listener: (message: unknown) => void): void }
    onDisconnect: { addListener(listener: () => void): void }
    postMessage(message: unknown): void
    disconnect(): void
  }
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

function submitOverPort<T>(
  runtime: ExtensionRuntime,
  extensionId: string,
  action: Extract<OjvBrowserAction, { action: 'retirarAssist' }>,
  unavailable: () => OjvBrowserError,
  onManualConfirmation?: () => void,
) {
  return new Promise<T>((resolve, reject) => {
    const port = runtime.connect?.(extensionId, { name: retiroPortName })
    if (!port) { reject(unavailable()); return }
    const { origin, pathname, search } = window.location
    let finished = false
    const timer = window.setTimeout(() => finish(), 105_000)
    const samePage = () => {
      const current = window.location
      return origin === current.origin && pathname === current.pathname && search === current.search
    }
    // Retiro can wait for the operator longer than the Chrome worker's idle window.
    const heartbeat = setInterval(() => {
      if (!samePage()) { finish(); return }
      try { port.postMessage({ heartbeat: true }) } catch { finish() }
    }, 15_000)
    function finish(reply?: ExtensionReply<T>) {
      if (finished) return
      finished = true
      window.clearTimeout(timer)
      clearInterval(heartbeat)
      try { port?.disconnect() } catch { /* Already disconnected. */ }
      if (!reply) reject(unavailable())
      else if (reply.ok) resolve(reply.value)
      else reject(new OjvBrowserError(reply.code, reply.message))
    }
    port.onDisconnect.addListener(() => {
      // Chrome exposes disconnection errors only during this callback.
      void runtime.lastError
      finish()
    })
    port.onMessage.addListener(message => {
      if (finished || !message || typeof message !== 'object') return
      if ('probe' in message && typeof message.probe === 'string') {
        if (!samePage()) {
          finish()
          return
        }
        try {
          port.postMessage({ echo: message.probe })
          if ('awaitingConfirmation' in message && message.awaitingConfirmation === true) onManualConfirmation?.()
        } catch { finish() }
      } else if ('reply' in message) {
        finish(message.reply as ExtensionReply<T>)
      }
    })
    try { port.postMessage({ action }) } catch { finish() }
  })
}

export function requestOjvBrowser<T>(
  action: OjvBrowserAction, config: OjvBrowserConfig, onManualConfirmation?: () => void,
): Promise<T> {
  if (window.location.origin !== config.origin) {
    return Promise.reject(new OjvBrowserError('origin', `Abre Notifica IA en ${config.origin} para conectar OJV.`))
  }
  const runtime = (window as Window & { chrome?: { runtime?: ExtensionRuntime } }).chrome?.runtime
  const unavailable = () => new OjvBrowserError('extension', 'Chrome no pudo comunicarse con Notifica IA · Conexión OJV. Comprueba que esté habilitada. Si acabas de instalarla o actualizarla, recarga esta página y vuelve a vincular la pestaña.')
  if (!runtime?.sendMessage) return Promise.reject(unavailable())
  if (action.action === 'retirarAssist') return submitOverPort<T>(runtime, config.extensionId, action, unavailable, onManualConfirmation)

  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new OjvBrowserError('extension', 'La extensión OJV no respondió. Vuelve a comprobar la conexión.'))
    }, action.action === 'pilot' ? 35_000 : action.action === 'readPdf' ? 25_000 : 15_000)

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
