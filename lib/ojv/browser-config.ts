import 'server-only'
import { appOrigin, ojvExtensionId, productionAppOrigin, type OjvBrowserConfig } from './browser-protocol'
import { configuredReceptorFor } from './receptor-check'

const extensionIdPattern = /^[a-p]{32}$/

export function getOjvBrowserConfig(): OjvBrowserConfig | null {
  if (process.env.OJV_BROWSER_ENABLED !== 'true') return null
  const receptorCheck = process.env.OJV_RECEPTOR_CHECK_ENABLED === 'true'
  if (process.env.NODE_ENV === 'development') return {
    origin: appOrigin, extensionId: ojvExtensionId, receptorCheck,
    retiroDispatch: receptorCheck && process.env.OJV_RETIRO_AUTHORIZATION_ENABLED === 'true' &&
      !!process.env.OJV_RETIRO_DISPATCH_PRIVATE_KEY?.trim(),
  }
  if (process.env.NODE_ENV !== 'production' || process.env.VERCEL_ENV !== 'production' ||
      process.env.APP_ORIGIN !== productionAppOrigin) return null

  const extensionId = process.env.OJV_EXTENSION_ID?.trim() ?? ''
  if (!extensionIdPattern.test(extensionId)) return null
  return { origin: productionAppOrigin, extensionId, receptorCheck }
}

export function getOjvRetiroBrowserConfig(): OjvBrowserConfig | null {
  const config = getOjvBrowserConfig()
  if (!config?.receptorCheck || process.env.OJV_RETIRO_AUTHORIZATION_ENABLED !== 'true' ||
      !process.env.OJV_RETIRO_DISPATCH_PRIVATE_KEY?.trim()) return null
  if (config.origin === appOrigin) return config

  const extensionId = process.env.OJV_RETIRO_PILOT_EXTENSION_ID?.trim() ?? ''
  if (!extensionIdPattern.test(extensionId) || extensionId === config.extensionId || extensionId === ojvExtensionId) return null
  return { ...config, extensionId, retiroDispatch: true }
}

export function getOjvProductionRetiroPilot(actor: Parameters<typeof configuredReceptorFor>[1]) {
  if (process.env.NODE_ENV !== 'production') return null
  const config = getOjvRetiroBrowserConfig()
  return config && configuredReceptorFor(process.env.OJV_RECEPTOR_BINDINGS, actor) ? config : null
}

export function getOjvRoleBrowserConfig(actor: Parameters<typeof configuredReceptorFor>[1] | null) {
  const config = getOjvBrowserConfig()
  const pilot = actor && getOjvProductionRetiroPilot(actor)
  return config && pilot ? { ...config, extensionId: pilot.extensionId } : config
}

export function getOjvAutofillModel() {
  const model = process.env.OJV_AUTOFILL_MODEL?.trim()
  return model && process.env.AI_GATEWAY_API_KEY?.trim() ? model : null
}
