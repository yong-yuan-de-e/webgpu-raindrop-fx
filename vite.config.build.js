import { defineConfig } from 'vite'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [{
    name: 'portable-declaration-imports',
    closeBundle() {
      // 声明使用 .js 路径，让消费方解析到同目录的 .d.ts。
      const types = fileURLToPath(new URL('./dist/types/', import.meta.url))
      for (const name of readdirSync(types, { recursive: true })) {
        if (!name.endsWith('.d.ts')) continue
        const path = join(types, name)
        const original = readFileSync(path, 'utf8')
        const portable = original.replace(/(from\s+['"])([^'"]+)\.ts(['"])/g, '$1$2.js$3')
        if (original !== portable) writeFileSync(path, portable)
      }
    },
  }],
  build: {
    lib: {
      entry: 'src/index.ts',
      name: 'RaindropFX',
    },
    outDir: 'dist',
    emptyOutDir: false,          // dist/types 由 tsc 先行发射，不能清掉
    minify: 'esbuild',
    rollupOptions: {
      output: [
        {
          format: 'es',
          entryFileNames: 'webgpu-raindrop-fx.js',
          chunkFileNames: 'webgpu-raindrop-fx.js',
          inlineDynamicImports: true,
        },
        {
          format: 'iife',
          exports: 'named',
          name: 'RaindropFX',
          entryFileNames: 'webgpu-raindrop-fx.global.js',
          inlineDynamicImports: true,
          // 普通脚本可直接 new RaindropFX()，也可访问命名导出。
          footer: 'RaindropFX = Object.assign(RaindropFX.default ?? RaindropFX, RaindropFX);',
        },
      ],
    },
  },
})
