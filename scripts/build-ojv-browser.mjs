import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createPublicKey, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { build } from 'vite'

const source = new URL('../browser-extension/ojv/', import.meta.url)
const [target, ...extra] = process.argv.slice(2)
if (extra.length || (target && !['--pilot', '--production-pilot', '--production', '--store'].includes(target))) {
  throw new Error('Use npm run ojv:browser:build [-- --pilot|--production-pilot|--production|--store]')
}
const targets = JSON.parse(await readFile(new URL('../lib/ojv/browser-targets.json', import.meta.url), 'utf8'))
const productionPilot = target === '--production-pilot'
const pilot = target === '--pilot' || productionPilot
const production = productionPilot || target === '--production' || target === '--store'
const origin = targets[production ? 'production' : 'development']
const receptorPublicKey = process.env.OJV_RECEPTOR_CHECK_PUBLIC_KEY?.trim() || ''
const dispatchPublicKey = process.env.OJV_RETIRO_DISPATCH_PUBLIC_KEY?.trim() || ''
const nativeConfirm = process.env.OJV_NATIVE_CONFIRM_ENABLED === 'true'
if (nativeConfirm && (process.platform !== 'win32' || !pilot || !dispatchPublicKey)) {
  throw new Error('Desktop confirmation is available only in a signed Windows pilot build.')
}
if (productionPilot && !nativeConfirm) throw new Error('The production pilot requires Windows desktop confirmation.')
if (dispatchPublicKey) {
  const key = createPublicKey({ key: Buffer.from(dispatchPublicKey, 'base64'), format: 'der', type: 'spki' })
  if (key.asymmetricKeyType !== 'ed25519' || !receptorPublicKey || (production && !productionPilot)) {
    throw new Error('Retiro dispatch requires an Ed25519 SPKI public key and the receptor key in a pilot build.')
  }
}
if (receptorPublicKey) {
  const key = createPublicKey({ key: Buffer.from(receptorPublicKey, 'base64'), format: 'der', type: 'spki' })
  const bits = key.asymmetricKeyDetails?.modulusLength
  if (key.asymmetricKeyType !== 'rsa' || !bits || bits < 2048 || bits > 4096) {
    throw new Error('OJV_RECEPTOR_CHECK_PUBLIC_KEY must be an RSA SPKI public key between 2048 and 4096 bits.')
  }
}
const suffix = target === '--store' ? '-store' : production ? '-production' : ''
const localData = process.platform === 'win32'
  ? process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
  : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support')
    : process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
if (pilot && !isAbsolute(localData)) throw new Error('The local application data path must be absolute.')
const output = pilot ? join(localData, 'Notifica IA', 'Chrome', productionPilot ? 'OJV Production Pilot' : 'OJV Pilot')
  : fileURLToPath(new URL(`../tmp/ojv-browser-extension${suffix}/`, import.meta.url))
const manifest = JSON.parse(await readFile(new URL('manifest.json', source), 'utf8'))
if (productionPilot) {
  const pilotKey = process.env.OJV_RETIRO_PILOT_EXTENSION_PUBLIC_KEY?.trim()
  if (!pilotKey || pilotKey === manifest.key || createPublicKey({
    key: Buffer.from(pilotKey, 'base64'), format: 'der', type: 'spki',
  }).asymmetricKeyType !== 'rsa') {
    throw new Error('The production pilot requires a separate RSA Chrome extension public key.')
  }
  manifest.key = pilotKey
  manifest.name = 'Notifica IA · Retiro OJV (piloto)'
  manifest.action.default_title = 'Vincular OJV con el piloto de Retiro de Notifica IA'
}
if (nativeConfirm) {
  manifest.version = productionPilot ? '0.8.4' : '0.8.3'
  manifest.permissions.push('nativeMessaging')
}
const { protocol, hostname } = new URL(origin)
manifest.externally_connectable.matches = [`${protocol}//${hostname}/retiros-y-devoluciones*`, `${protocol}//${hostname}/roles/*`, `${protocol}//${hostname}/demandas/nueva*`]
if (productionPilot) manifest.externally_connectable.matches = [manifest.externally_connectable.matches[0]]
if (target === '--store') delete manifest.key

// Compile both bundles before touching a directory that Chrome may already use.
const artifacts = new Map()
for (const entry of ['background', 'portal']) {
  const filename = `${entry}.js`
  const result = await build({
    configFile: false,
    publicDir: false,
    define: { __OJV_NATIVE_CONFIRM_ENABLED__: JSON.stringify(nativeConfirm),
      __OJV_BUILD_ORIGIN__: JSON.stringify(origin), __OJV_RECEPTOR_PUBLIC_KEY__: JSON.stringify(receptorPublicKey),
      __OJV_RETIRO_DISPATCH_PUBLIC_KEY__: JSON.stringify(dispatchPublicKey) },
    build: {
      write: false,
      outDir: output,
      emptyOutDir: false,
      lib: {
        entry: fileURLToPath(new URL(`${entry}.js`, source)),
        name: 'NotificaOjv',
        formats: ['iife'],
        fileName: () => filename,
      },
    },
  })
  const [compiled] = Array.isArray(result) ? result : [result]
  const [chunk] = compiled.output ?? []
  if (compiled.output?.length !== 1 || chunk?.type !== 'chunk' || chunk.fileName !== filename) {
    throw new Error(`The extension build produced unexpected files for ${filename}.`)
  }
  artifacts.set(filename, chunk.code)
}
artifacts.set('manifest.json', JSON.stringify(manifest, null, 2) + '\n')
await mkdir(output, { recursive: true })
for (const [name, content] of artifacts) {
  const temporary = join(output, `.${name}.${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, content, { flag: 'wx' })
    await rename(temporary, join(output, name))
  } finally {
    await rm(temporary, { force: true })
  }
}
process.stdout.write(`OJV extension built at ${output}\n`)
