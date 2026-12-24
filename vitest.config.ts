import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

// Config propia de los tests (no carga los plugins de la app, p. ej. PWA).
// Corre en Node sin red; los tests que necesitan DOM lo piden con `// @vitest-environment happy-dom`.
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Sin umbral: la cifra informa, no bloquea. `include` cuenta también lo que ningún test importa.
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.ts', 'src/test/**', 'src/**/*.d.ts'],
      reporter: ['text', 'text-summary'],
    },
  },
})
