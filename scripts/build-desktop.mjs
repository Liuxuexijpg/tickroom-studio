import { build } from 'esbuild'
await build({
  entryPoints: [
    'desktop/main.ts',
    'desktop/preload.ts',
    'desktop/journal-worker.ts',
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
