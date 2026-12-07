/**
 * "Repartir con IA" en la vista Semana: la IA (falsa) propone un día por tarea,
 * se acepta un día, se guarda el plan_date y se puede deshacer.
 */
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { buildFixtures } from './fixtures/data'
import { mockSession, SESSION_STORAGE_KEY } from './fixtures/session'
import { installMocks, newLog } from './mock'
import { ROOT } from './paths'

const SHOTS = path.join(ROOT, 'docs/diseno/2026-12-01-tareas-semana/despues')

async function settle(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 5_000 })
}

test('week planner proposes a day per task, saves an accepted day and undoes it', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const log = newLog()
  await installMocks(page, buildFixtures({ onboarded: true }), log)
  // La IA falsa responde con lo que recibe: todo al primer día que queda, y una fecha ajena que la app descarta.
  const bodies: Record<string, unknown>[] = []
  await page.route('**/api/plan-meta', (route) => {
    const body = route.request().postDataJSON() as { days: { date: string }[]; tasks: { id: string }[] }
    bodies.push(body as unknown as Record<string, unknown>)
    const first = body.days[0].date
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        reply: 'Puse primero lo que vence antes.',
        assignments: [
          ...body.tasks.slice(0, 2).map((t) => ({ taskId: t.id, date: first, reason: 'Es el día con más espacio' })),
          { taskId: body.tasks[2].id, date: '1999-01-01', reason: 'fuera' },
        ],
        notes: [],
      }),
    })
  })
  const patches: Record<string, unknown>[] = []
  page.on('request', (r) => {
    if (r.method() === 'PATCH' && new URL(r.url()).pathname === '/rest/v1/tasks') patches.push(r.postDataJSON())
  })
  await page.addInitScript(
    ({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session))
      localStorage.setItem('logralo.tour.organizar-ia', '1')
      sessionStorage.setItem('logralo.backfill-v1', '1')
    },
    { key: SESSION_STORAGE_KEY, session: mockSession() },
  )
  await page.goto('/calendario')
  await page.getByRole('button', { name: 'Semana' }).click()
  await page.getByRole('button', { name: 'Repartir con IA' }).click()

  const sheet = page.getByRole('dialog', { name: 'Repartir la semana' })
  await sheet.getByRole('button', { name: /Proponer un reparto \(5 tareas\)/ }).click()
  await expect(sheet.getByText('Puse primero lo que vence antes.')).toBeVisible()
  expect(bodies[0]).toMatchObject({ action: 'week', tasks: expect.any(Array), days: expect.any(Array) })
  expect((bodies[0].tasks as unknown[]).length).toBe(5)

  const proposal = sheet.getByRole('region', { name: 'Reparto propuesto' })
  await expect(proposal.getByText('Es el día con más espacio')).toHaveCount(2)
  await settle(page)
  await page.screenshot({ path: path.join(SHOTS, 'repartir-semana__390__claro.png') })

  await proposal.getByRole('button', { name: /^Aceptar/ }).click()
  await expect(proposal.getByText('Quedó en el día.')).toBeVisible()
  expect(patches).toHaveLength(2)
  for (const p of patches) expect(p).toEqual({ plan_date: (bodies[0].days as { date: string }[])[0].date })

  await proposal.getByRole('button', { name: 'Deshacer' }).click()
  await expect(proposal.getByRole('button', { name: /^Aceptar/ })).toBeVisible()
  expect(patches.slice(2)).toEqual([
    { plan_date: null, week_start: expect.any(String), start_time: null },
    { plan_date: null, week_start: expect.any(String), start_time: null },
  ])
  expect(log.consoleErrors).toEqual([])
  expect(log.pageErrors).toEqual([])
  await page.close()
})
