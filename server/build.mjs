import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
await build({
  entryPoints: ['src/start.ts', 'src/bridge.ts'],
  outdir: 'out',
  outExtension: { '.js': '.cjs' },
  define: {
    TICKROOM_RELEASE: JSON.stringify(
      JSON.parse(readFileSync(new URL('./package.json', import.meta.url)))
        .version,
    ),
  },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  packages: 'external',
})
