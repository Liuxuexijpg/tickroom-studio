import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    watch: { ignored: ['**/release/**', '**/desktop-build/**'] },
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,db,sqlite}',
        '**/.git/**',
        '**/release/**',
        '**/desktop-build/**',
      ],
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/\/node_modules\/(react-dom|react|scheduler|zustand)\//.test(id))
            return 'ui'
          if (id.includes('/node_modules/zod/')) return 'validation'
          if (id.includes('/src/domain/')) return 'workspace'
        },
      },
    },
  },
})
