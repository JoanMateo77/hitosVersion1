import { defineConfig } from '@playwright/test'
import { MOCK_SUPABASE_URL } from './fixtures/session'

/**
 * Encabezados de seguridad (npm run e2e:security): corre sobre la versión
 * compilada, servida con los encabezados de vercel.json. El servidor de
 * desarrollo no sirve para esto: inyecta scripts que producción no tiene.
 */
const PORT = Number(process.env.SECURITY_E2E_PORT) || 5197
const OUT = 'test-results/security-dist'

export default defineConfig({
  testDir: '.',
  testMatch: ['security.spec.ts'],
  outputDir: '../test-results/security-e2e',
  fullyParallel: true,
  retries: 0,
  timeout: 60_000,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, browserName: 'chromium', locale: 'es-CO' },
  webServer: {
    command: `npx vite build --outDir ${OUT} --logLevel error && npx vite preview --outDir ${OUT} --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    cwd: '..',
    env: { VITE_SUPABASE_URL: MOCK_SUPABASE_URL, VITE_SUPABASE_ANON_KEY: 'mock-anon-key' },
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
