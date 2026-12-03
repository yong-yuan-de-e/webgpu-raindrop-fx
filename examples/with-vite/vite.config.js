import { defineConfig } from 'vite'

// 相对资源路径支持子目录部署。
export default defineConfig({
  base: './',
  server: { port: 5199, strictPort: true },
})
