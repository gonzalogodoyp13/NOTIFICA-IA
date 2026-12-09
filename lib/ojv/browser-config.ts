import 'server-only'
import { appOrigin, ojvExtensionId, productionAppOrigin, type OjvBrowserConfig } from './browser-protocol'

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
  if (!/^[a-p]{32}$/.test(extensionId)) return null
  return { origin: productionAppOrigin, extensionId, receptorCheck }
}

export function getOjvAutofillModel() {
  const model = process.env.OJV_AUTOFILL_MODEL?.trim()
  return model && process.env.AI_GATEWAY_API_KEY?.trim() ? model : null
}
