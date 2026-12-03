import { defineConfig } from 'vite'

export default defineConfig({
  root: '.',
  server: {
    port: 5197,
    strictPort: true,
    open: '/playground/',
  },
})
