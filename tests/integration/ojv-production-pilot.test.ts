import { afterEach, describe, expect, it, vi } from 'vitest'
import { getOjvBrowserConfig, getOjvProductionRetiroPilot, getOjvRetiroBrowserConfig, getOjvRoleBrowserConfig } from '@/lib/ojv/browser-config'
import { appOrigin, ojvExtensionId, productionAppOrigin } from '@/lib/ojv/browser-protocol'

vi.mock('server-only', () => ({}))

const receptor = { authUserId: '82fcbdcb-a14f-403e-ae72-59d3618b3b9d', officeId: 10 }
const standardExtensionId = 'a'.repeat(32)
const pilotExtensionId = 'b'.repeat(32)

function productionPilotEnvironment() {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('APP_ORIGIN', productionAppOrigin)
  vi.stubEnv('OJV_BROWSER_ENABLED', 'true')
  vi.stubEnv('OJV_RECEPTOR_CHECK_ENABLED', 'true')
  vi.stubEnv('OJV_RETIRO_AUTHORIZATION_ENABLED', 'true')
  vi.stubEnv('OJV_EXTENSION_ID', standardExtensionId)
  vi.stubEnv('OJV_RETIRO_PILOT_EXTENSION_ID', pilotExtensionId)
  vi.stubEnv('OJV_RETIRO_DISPATCH_PRIVATE_KEY', 'configured')
  vi.stubEnv('OJV_RECEPTOR_BINDINGS', JSON.stringify([{ ...receptor, rut: '12345678-5' }]))
}

afterEach(() => vi.unstubAllEnvs())

describe('production Retiro pilot', () => {
  it('offers the dedicated extension only to the enrolled account in the enrolled office', () => {
    productionPilotEnvironment()
    expect(getOjvBrowserConfig()).toEqual({
      origin: productionAppOrigin, extensionId: standardExtensionId, receptorCheck: true,
    })
    expect(getOjvProductionRetiroPilot(receptor)).toEqual({
      origin: productionAppOrigin, extensionId: pilotExtensionId, retiroDispatch: true, receptorCheck: true,
    })
    expect(getOjvProductionRetiroPilot({ ...receptor, officeId: 11 })).toBeNull()
    expect(getOjvProductionRetiroPilot({ ...receptor, authUserId: '9fadcea7-60c1-49c0-86ec-c07e9fcbaa00' })).toBeNull()
  })

  it('connects enrolled Documentos users to the same extension without enabling Retiro in Documentos', () => {
    productionPilotEnvironment()
    expect(getOjvRoleBrowserConfig(receptor)).toEqual({
      origin: productionAppOrigin, extensionId: pilotExtensionId, receptorCheck: true,
    })
    expect(getOjvRoleBrowserConfig({ ...receptor, officeId: 11 })).toMatchObject({ extensionId: standardExtensionId })
    expect(getOjvRoleBrowserConfig(null)).toMatchObject({ extensionId: standardExtensionId })
  })

  it.each([
    ['VERCEL_ENV', 'preview'],
    ['APP_ORIGIN', 'https://preview.notificaia.cl'],
    ['OJV_RETIRO_AUTHORIZATION_ENABLED', 'false'],
    ['OJV_RECEPTOR_CHECK_ENABLED', 'false'],
    ['OJV_RETIRO_DISPATCH_PRIVATE_KEY', ''],
    ['OJV_RETIRO_PILOT_EXTENSION_ID', ''],
    ['OJV_RETIRO_PILOT_EXTENSION_ID', standardExtensionId],
    ['OJV_RETIRO_PILOT_EXTENSION_ID', ojvExtensionId],
  ])('disables dispatch when %s is %s', (key, value) => {
    productionPilotEnvironment()
    vi.stubEnv(key, value)
    expect(getOjvRetiroBrowserConfig()).toBeNull()
    expect(getOjvProductionRetiroPilot(receptor)).toBeNull()
  })

  it('preserves the localhost pilot with its original extension ID', () => {
    productionPilotEnvironment()
    vi.stubEnv('NODE_ENV', 'development')
    expect(getOjvRetiroBrowserConfig()).toMatchObject({
      origin: appOrigin, extensionId: ojvExtensionId, retiroDispatch: true,
    })
    expect(getOjvProductionRetiroPilot(receptor)).toBeNull()
  })
})
