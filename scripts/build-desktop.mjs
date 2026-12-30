import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { build } from 'esbuild'
await build({
  entryPoints: [
    'desktop/main.ts',
    'desktop/preload.ts',
    'desktop/journal-worker.ts',
    'desktop/agent-bridge.ts',
    'desktop/widget-preload.ts',
    'desktop/dock-preload.ts',
    'desktop/shelf-preload.ts',
    'desktop/cloud-inbox.ts',
  ],
  outdir: 'desktop-build',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron', 'electron-updater'],
  logLevel: 'info',
})
mkdirSync('desktop-build/web/assets', { recursive: true })
for (const asset of ['capsule', 'dock', 'shelf'])
  for (const ext of ['html', 'js', 'css']) {
    const name = asset + '.' + ext
    copyFileSync(
      'desktop/' + name,
      'desktop-build/web/' + (ext === 'html' ? '' : 'assets/') + name,
    )
  }
for (const [source, dest] of [
  ['pdf', 'pdf'],
  ['pdf.worker', 'worker'],
]) {
  copyFileSync(
    'node_modules/pdfjs-dist/build/' + source + '.min.mjs',
    'desktop-build/web/assets/shelf-' + dest + '.js',
  )
}
mkdirSync('desktop-build/web/licenses', { recursive: true })
const notices = ['pdfjs-dist', 'xmlchars', 'yauzl', 'pend'].map(
  (name) =>
    name + '\n' + readFileSync(join('node_modules', name, 'LICENSE'), 'utf8'),
)
notices.push('saxes\n' + readFileSync('desktop/saxes-license.txt', 'utf8'))
writeFileSync(
  'desktop-build/web/licenses/Project-files.txt',
  notices.join('\n\n'),
)
if (process.platform === 'win32') {
  const compiler = join(
    process.env.SystemRoot,
    'Microsoft.NET',
    'Framework64',
    'v4.0.30319',
    'csc.exe',
  )
  execFileSync(
    compiler,
    [
      '/nologo',
      '/target:exe',
      '/optimize+',
      '/out:' + join('desktop-build', 'tickroom-foreground.exe'),
      join('desktop', 'Foreground.cs'),
    ],
    { windowsHide: true, stdio: 'inherit' },
  )
}
