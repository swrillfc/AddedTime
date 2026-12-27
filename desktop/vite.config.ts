import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false, // keep Rust errors visible in `tauri dev`
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    strictPort: true, // must match devUrl in tauri.conf.json
    watch: { ignored: ['**/src-tauri/**'] },
  },
  build: { target: 'safari16' },
  test: { environment: 'jsdom', globals: true, setupFiles: './src/test/setup.ts' },
})
