import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// The Go server (default :8080) serves /api; in development Vite proxies to it.
const API = process.env.LINER_API ?? 'http://127.0.0.1:8080'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { '/api': { target: API, changeOrigin: false } },
  },
  preview: {
    proxy: { '/api': { target: API, changeOrigin: false } },
  },
  test: {
    environment: 'jsdom',
  },
})
