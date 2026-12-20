import { build } from 'esbuild'
await build({
  entryPoints: ['src/start.ts', 'src/bridge.ts'],
  outdir: 'out',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  packages: 'external',
})
