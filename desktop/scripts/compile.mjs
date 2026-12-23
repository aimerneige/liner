// Bundles the main process and the preload script into out/.
import { build } from 'esbuild'
import { cpSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
rmSync('out', { recursive: true, force: true })
await build({
  entryPoints: { main: 'src/main.ts', preload: 'src/preload.ts' },
  outdir: 'out',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  logLevel: 'warning',
})
cpSync('src/splash.html', 'out/splash.html')
for (const icon of ['tray.png', 'trayTemplate.png', 'trayTemplate@2x.png']) cpSync(`build/${icon}`, `out/${icon}`)
