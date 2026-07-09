import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    // Dev-only proxy to the local capture backend, which serves the session
    // dataset, run payloads, and the /api endpoints. String-shorthand entries
    // imply `changeOrigin: true` (the object form defaults it to false and
    // would forward the dev server's Host header). In production the backend
    // serves the built app same-origin, so no proxy is involved.
    proxy: {
      '/api': 'http://127.0.0.1:5273',
      '/dataset.json': 'http://127.0.0.1:5273',
      '/runs': 'http://127.0.0.1:5273',
    },
  },
})
