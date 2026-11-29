import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const source = new URL('../browser-extension/ojv/', import.meta.url)
const [target, ...extra] = process.argv.slice(2)
if (extra.length || (target && !['--production', '--store'].includes(target))) {
  throw new Error('Use npm run ojv:browser:build [-- --production|--store]')
}
const targets = JSON.parse(await readFile(new URL('../lib/ojv/browser-targets.json', import.meta.url), 'utf8'))
const origin = targets[target ? 'production' : 'development']
const suffix = target === '--store' ? '-store' : target ? '-production' : ''
const output = new URL(`../tmp/ojv-browser-extension${suffix}/`, import.meta.url)
const manifest = JSON.parse(await readFile(new URL('manifest.json', source), 'utf8'))
const { protocol, hostname } = new URL(origin)
manifest.externally_connectable.matches = [`${protocol}//${hostname}/roles/*`, `${protocol}//${hostname}/demandas/nueva*`]
if (target === '--store') delete manifest.key

await mkdir(output, { recursive: true })
for (const entry of ['background', 'portal']) {
  await build({
    configFile: false,
    publicDir: false,
    define: { __OJV_BUILD_ORIGIN__: JSON.stringify(origin) },
    build: {
      outDir: fileURLToPath(output),
      emptyOutDir: false,
      lib: {
        entry: fileURLToPath(new URL(`${entry}.js`, source)),
        name: 'NotificaOjv',
        formats: ['iife'],
        fileName: () => `${entry}.js`,
      },
    },
  })
}
await writeFile(new URL('manifest.json', output), JSON.stringify(manifest, null, 2) + '\n')
