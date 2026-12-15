import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { apiDevPlugin } from './scripts/vite-api-dev.ts'
import { offlineBuild } from './scripts/offline-build.ts'

// https://vite.dev/config/
export default defineConfig({
  build: {
    sourcemap: false,
  },
  plugins: [react(), apiDevPlugin(), offlineBuild()],
})
