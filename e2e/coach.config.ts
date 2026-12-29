import { defineConfig } from '@playwright/test'
import { MOCK_SUPABASE_URL } from './fixtures/session'

/**
 * Pruebas de interacción del coach (npm run e2e:coach) contra el backend falso
 * de e2e/mock.ts. Corren sobre la versión compilada: en desarrollo React repite
 * los efectos y eso esconde errores que sí llegan a producción.
 */
const PORT = Number(process.env.COACH_E2E_PORT) || 5198
// Una carpeta por puerto: dos tandas en paralelo no se pisan la compilación.
const OUT = `test-results/coach-dist-${PORT}`

export default defineConfig({
  testDir: '.',
  testMatch: ['coach-chat.spec.ts', 'coach-wizard.spec.ts', 'focus.spec.ts', 'day-planner.spec.ts', 'notes-checklist.spec.ts', 'notes-editor.spec.ts', 'notes-native.spec.ts', 'reliability.spec.ts', 'ia-tour.spec.ts', 'week-tasks.spec.ts', 'task-focus.spec.ts', 'week-planner.spec.ts', 'drafts-signout.spec.ts', 'notes-slow.spec.ts', 'form-drafts.spec.ts', 'goal-fab.spec.ts'],
  outputDir: '../test-results/coach-e2e',
  retries: 0,
  timeout: 90_000,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, browserName: 'chromium', serviceWorkers: 'block', locale: 'es-CO' },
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
