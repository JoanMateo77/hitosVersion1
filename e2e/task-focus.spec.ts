/**
 * Enfoque opcional de una tarea: se entra desde su hoja, el tiempo se guarda al
 * pausar y un solo cronómetro corre a la vez. Progreso muestra el tiempo en
 * tareas. Supabase es falso (e2e/mock.ts).
 */
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { buildFixtures, type Tables } from './fixtures/data'
import { stamp } from './fixtures/dates'
import { mockSession, SESSION_STORAGE_KEY } from './fixtures/session'
import { installMocks, newLog, type PageLog } from './mock'
import { ROOT } from './paths'

const SHOTS = path.join(ROOT, 'docs/diseno/2026-12-01-tareas-semana/despues')
const TASK = 'Pagar la factura del celular'

async function open(page: Page, url: string, tables: Tables = buildFixtures({ onboarded: true })): Promise<PageLog> {
  const log = newLog()
  await installMocks(page, tables, log)
  await page.addInitScript(
    ({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session))
      localStorage.setItem('hito-theme', 'claro')
      localStorage.setItem('logralo.tour.organizar-ia', '1')
      sessionStorage.setItem('logralo.backfill-v1', '1')
    },
    { key: SESSION_STORAGE_KEY, session: mockSession() },
  )
  await page.goto(url)
  return log
}

async function settle(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 5_000 })
}

/** Cuerpos de los PATCH a una tabla. */
function patches(page: Page, table: string): Record<string, unknown>[] {
  const bodies: Record<string, unknown>[] = []
  page.on('request', (req) => {
    if (req.method() === 'PATCH' && new URL(req.url()).pathname === `/rest/v1/${table}`) bodies.push(req.postDataJSON())
  })
  return bodies
}

async function openFocus(page: Page) {
  await page.getByRole('region', { name: 'Más tarde hoy' }).getByRole('button', { name: `${TASK} 15 min` }).click()
  await page.getByRole('dialog', { name: 'Tarea' }).getByRole('button', { name: 'Enfocarme' }).click()
  await expect(page).toHaveURL(/\/tarea\/[^/]+\/enfoque$/)
  await expect(page.getByRole('heading', { name: TASK })).toBeVisible()
}

test('focus starts from the task sheet and pausing saves the time', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const taskPatches = patches(page, 'tasks')
  const log = await open(page, '/')
  await openFocus(page)
  await expect(page.getByText('25:00')).toBeVisible()

  await page.getByRole('button', { name: 'Empezar ciclo' }).click()
  await expect.poll(() => taskPatches.length).toBe(1)
  expect(taskPatches[0]).toEqual({ focus_started_at: expect.any(String) })
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible()
  // El anillo avanza con una transición de 1 s: nunca queda quieto mientras corre.
  await page.waitForTimeout(2_200)
  await page.screenshot({ path: path.join(SHOTS, 'enfoque__390__claro.png') })

  await page.getByRole('button', { name: 'Pausar' }).click()
  await expect.poll(() => taskPatches.length).toBe(2)
  expect(taskPatches[1]).toMatchObject({ focus_started_at: null })
  expect(taskPatches[1].spent_seconds).toBeGreaterThanOrEqual(2)
  await expect(page.getByRole('button', { name: 'Reanudar' })).toBeVisible()
  await expect(page.getByText('ciclo de 25 min, en pausa')).toBeVisible()

  await page.getByRole('button', { name: 'Marcar como hecha' }).click()
  await expect.poll(() => taskPatches.length).toBe(3)
  expect(taskPatches[2]).toMatchObject({ status: 'done', focus_started_at: null })
  await expect(page.getByRole('heading', { name: 'Tarea hecha' })).toBeVisible()

  expect(log.consoleErrors).toEqual([])
  expect(log.pageErrors).toEqual([])
  await page.close()
})

test('only one timer runs: another task in focus is paused first', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const tables = buildFixtures({ onboarded: true })
  const other = tables.tasks.find((t) => t.title === 'Leer el capítulo 4')!
  other.focus_started_at = stamp(0, '00:01')
  other.spent_seconds = 0
  const taskPatches = patches(page, 'tasks')
  await open(page, '/', tables)
  await openFocus(page)

  await page.getByRole('button', { name: 'Empezar ciclo' }).click()
  const prompt = page.getByRole('alertdialog', { name: 'Otro cronómetro en marcha' })
  await expect(prompt.getByText('"Leer el capítulo 4" tiene el cronómetro en marcha.')).toBeVisible()
  await prompt.getByRole('button', { name: 'Pausarlo y empezar' }).click()
  await expect.poll(() => taskPatches.length).toBe(2)
  expect(taskPatches[0]).toMatchObject({ focus_started_at: null })
  expect(taskPatches[1]).toEqual({ focus_started_at: expect.any(String) })
  await page.close()
})

test('progress shows the time spent on tasks', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const tables = buildFixtures({ onboarded: true })
  const u = tables.profiles[0].id
  const done = [
    { title: 'Informe mensual', area: 'carrera', duration_min: 60, spent_seconds: 4500, days: -1 },
    { title: 'Revisar contrato', area: 'carrera', duration_min: 30, spent_seconds: 2400, days: -3 },
    { title: 'Pagar impuestos', area: 'finanzas', duration_min: 45, spent_seconds: 3300, days: -8 },
    { title: 'Preparar clase', area: 'aprendizaje', duration_min: 60, spent_seconds: 4200, days: -10 },
    { title: 'Ordenar facturas', area: 'finanzas', duration_min: 30, spent_seconds: 1800, days: -15 },
    { title: 'Leer artículo', area: 'aprendizaje', duration_min: 20, spent_seconds: 1500, days: -22 },
  ]
  done.forEach((t, i) =>
    tables.tasks.push({
      id: `00000000-0000-4000-8099-00000000000${i}`,
      user_id: u,
      goal_id: null,
      title: t.title,
      plan_date: null,
      week_start: null,
      start_time: null,
      duration_min: t.duration_min,
      due_date: null,
      spent_seconds: t.spent_seconds,
      focus_started_at: null,
      area: t.area,
      source: 'user',
      status: 'done',
      created_at: stamp(t.days, '08:00'),
      done_at: stamp(t.days, '18:00'),
    }),
  )
  const log = await open(page, '/progreso', tables)
  const section = page.getByRole('region', { name: 'Tiempo en tareas' })
  await expect(section.getByText(/Tus tareas suelen tomar un \d+ % más de lo que estimas\./)).toBeVisible()
  await expect(section.getByText('Tiempo real por área')).toBeVisible()
  await section.scrollIntoViewIfNeeded()
  await settle(page)
  await section.screenshot({ path: path.join(SHOTS, 'progreso-tiempo__390__claro.png') })
  expect(log.consoleErrors).toEqual([])
  expect(log.pageErrors).toEqual([])
  await page.close()
})
