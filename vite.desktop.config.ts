import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [react()],
  build: {
    outDir: 'dist-desktop',
    emptyOutDir: true,
    sourcemap: false,
    rolldownOptions: { input: 'desktop.html' },
  },
})
