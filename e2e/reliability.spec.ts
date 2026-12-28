/**
 * Cuando algo falla o se toca por error, la persona se entera y no pierde nada.
 * Supabase es falso (e2e/mock.ts); los fallos se fuerzan por ruta.
 */
import { expect, test, type Browser, type Page } from '@playwright/test'
import { buildFixtures, GOAL_IDS, type Tables } from './fixtures/data'
import { dayOffset } from './fixtures/dates'
import { mockSession, SESSION_STORAGE_KEY } from './fixtures/session'
import { installMocks, newLog } from './mock'

const TASK = 'Pagar la factura del celular'

async function open(browser: Browser, path: string, edit?: (t: Tables) => void) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const tables = buildFixtures({ onboarded: true })
  edit?.(tables)
  await installMocks(page, tables, newLog())
  await page.addInitScript(
    ({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session))
      localStorage.setItem('logralo.tour.organizar-ia', '1')
      sessionStorage.setItem('logralo.backfill-v1', '1')
    },
    { key: SESSION_STORAGE_KEY, session: mockSession() },
  )
  await page.goto(path)
  return page
}

/** Hace fallar un método de una tabla hasta llamar a la función que devuelve. */
async function failing(page: Page, table: string, method: string) {
  let on = true
  await page.route(`**/rest/v1/${table}**`, (route) =>
    on && route.request().method() === method
      ? route.fulfill({
          // Un 503 lo reintenta solo el cliente de Supabase y el aviso tardaría segundos.
          status: 500,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: '{"message":"offline"}',
        })
      : route.fallback(),
  )
  return () => {
    on = false
  }
}

/** Deja en curso una sesión de hoy. Según el día, los datos la traen ya cumplida: se borra su cierre. */
function runToday(t: Tables, id: string, over: Record<string, unknown> = {}) {
  const s = t.sessions.find((x) => x.session_date === dayOffset(0))!
  Object.assign(s, {
    id,
    status: 'running',
    target_kind: 'time',
    target_value: 25,
    unit: null,
    started_at: new Date(Date.now() - 60_000).toISOString(),
    ended_at: null,
    actual_value: null,
    accomplishment: null,
    ...over,
  })
}

const toast = (page: Page) => page.locator('.toast')

test('a session you could not do says so and can be undone', async ({ browser }) => {
  const page = await open(browser, '/', (t) => {
    for (const s of t.sessions) if (s.session_date === dayOffset(0)) s.status = 'missed'
  })
  await page.getByText(/^Hecho hoy|^Cerrado hoy/).click()
  const row = page.locator('.today-item', { hasText: 'Sesión ·' }).first()
  await expect(row.getByText('No pude')).toBeVisible()
  await expect(row.locator('.today-item__check--done')).toHaveCount(0)
  const missed = page.locator('.today-item__sub', { hasText: 'No pude' })
  const before = await missed.count()
  await row.getByRole('button', { name: 'Deshacer' }).click()
  await expect(missed).toHaveCount(before - 1)
  await page.close()
})

test('Today keeps what it shows when a refresh fails', async ({ browser }) => {
  const page = await open(browser, '/')
  await expect(page.getByText(TASK)).toBeVisible()
  await failing(page, 'goals', 'GET')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(toast(page)).toContainText('No pudimos actualizar')
  await expect(page.getByText(TASK)).toBeVisible()
  await page.close()
})

test('a failed check on Today is reported where it can be seen', async ({ browser }) => {
  const page = await open(browser, '/')
  await failing(page, 'tasks', 'PATCH')
  await page.getByRole('button', { name: `Marcar "${TASK}" como hecho` }).click()
  await expect(toast(page)).toContainText('No se pudo guardar el cambio')
  await page.close()
})

test('a deleted task and discarded leftovers can be brought back', async ({ browser }) => {
  const page = await open(browser, '/')
  const week = page.getByRole('region', { name: 'Esta semana' })
  await week.getByRole('button', { name: 'Descartar' }).click()
  await expect(week.getByText('1 tarea de la semana pasada')).toHaveCount(0)
  await toast(page).getByRole('button', { name: 'Deshacer' }).click()
  await expect(week.getByText('1 tarea de la semana pasada')).toBeVisible()

  await page.getByRole('button', { name: new RegExp(`^${TASK}`) }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Eliminar' }).click()
  await expect(page.getByText(TASK)).toHaveCount(0)
  await toast(page).getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByText(TASK)).toBeVisible()
  await page.close()
})

test('closing an edited task asks before dropping the changes', async ({ browser }) => {
  const page = await open(browser, '/')
  await page.getByRole('button', { name: new RegExp(`^${TASK}`) }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: '1 h', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(sheet.getByText('Tienes cambios sin guardar')).toBeVisible()
  await sheet.getByRole('button', { name: 'Seguir editando' }).click()
  await expect(sheet.getByRole('button', { name: '1 h', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await sheet.getByRole('button', { name: 'Descartar' }).click()
  await expect(sheet).toBeHidden()
  await page.close()
})

test('the Agenda never shows an empty day when it could not load it', async ({ browser }) => {
  // Sin meta: con ella, los días que tienen sesión de esa meta el evento se pliega dentro.
  const page = await open(browser, '/calendario', (t) => {
    for (const e of t.events) e.goal_id = null
  })
  await expect(page.getByText('Demo de la app con amigos')).toBeVisible()
  const recover = await failing(page, 'events', 'GET')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  await expect(page.getByText(/Nada agendado/)).toHaveCount(0)
  recover()
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByText('Clase de conversación en inglés')).toBeVisible()
  await page.close()
})

test('a deleted event can be brought back', async ({ browser }) => {
  const page = await open(browser, '/calendario')
  const title = 'Demo de la app con amigos'
  await page.getByRole('button', { name: new RegExp(title) }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Borrar evento' }).click()
  await expect(page.getByText(title)).toHaveCount(0)
  await toast(page).getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByText(title)).toBeVisible()
  await page.close()
})

test('Habits offers a retry when it cannot load, and archiving can be undone', async ({ browser }) => {
  const page = await open(browser, '/perfil')
  const recover = await failing(page, 'habits', 'GET')
  await page.getByRole('link', { name: 'Hábitos' }).last().click()
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  recover()
  await page.getByRole('button', { name: 'Reintentar' }).click()
  const row = page.locator('.hab-list__item', { hasText: 'Leer 10 páginas' })
  await expect(row).toBeVisible()

  await row.scrollIntoViewIfNeeded()
  const box = (await row.boundingBox())!
  await page.mouse.move(box.x + 250, box.y + 30)
  await page.mouse.down()
  await page.mouse.move(box.x + 20, box.y + 30, { steps: 8 })
  await page.mouse.up()
  await row.getByRole('button', { name: 'Archivar' }).click()
  await expect(row).toHaveCount(0)
  await toast(page).getByRole('button', { name: 'Deshacer' }).click()
  await expect(row).toBeVisible()
  await page.close()
})

test('the review says it could not load instead of "nothing to review"', async ({ browser }) => {
  const page = await open(browser, '/perfil')
  await failing(page, 'goals', 'GET')
  await page.goto('/revision')
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  await expect(page.getByText(/Nada para revisar/)).toHaveCount(0)
  await page.close()
})

test('a stage that could not be saved keeps its text', async ({ browser }) => {
  const page = await open(browser, `/metas/${GOAL_IDS.salud}`)
  const recover = await failing(page, 'milestones', 'POST')
  await page.getByRole('button', { name: /Agregar etapa/ }).click()
  const field = page.getByPlaceholder(/etapa/i)
  await field.fill('Descansar una semana')
  await field.press('Enter')
  await expect(toast(page)).toContainText('No se pudo agregar la etapa')
  recover()
  await toast(page).getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByText('Descansar una semana')).toBeVisible()
  await page.close()
})

test('the next lesson starts at the top', async ({ browser }) => {
  const page = await open(browser, '/aprender')
  await page.locator('.learn-card').first().click()
  await page.locator('.lesson-row').first().click()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.getByRole('button', { name: /Siguiente/ }).last().click()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await page.close()
})

test('"Terminé" by mistake can go back to the running session', async ({ browser }) => {
  const page = await open(browser, '/', (t) => runToday(t, '00000000-0000-4000-8000-00000000abcd'))
  await page.goto('/sesion/00000000-0000-4000-8000-00000000abcd')
  await page.getByRole('button', { name: 'Terminé' }).click()
  await page.getByRole('button', { name: 'Seguir con la sesión' }).click()
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible()
  await page.close()
})

test('the count of a session survives leaving it', async ({ browser }) => {
  const id = '00000000-0000-4000-8000-00000000abce'
  const page = await open(browser, '/', (t) => runToday(t, id, { target_kind: 'count', target_value: 5, unit: 'páginas' }))
  await page.goto(`/sesion/${id}`)
  const plus = page.getByRole('button', { name: 'Sumar uno' })
  await plus.click()
  await plus.click()
  const saved = page.waitForResponse((res) => res.request().method() === 'PATCH' && res.url().includes('/sessions'))
  await page.getByRole('link', { name: 'Volver a tu día' }).click()
  await saved
  await page.goto(`/sesion/${id}`)
  await expect(page.locator('.ring__time')).toContainText('2')
  await page.close()
})

test('a failed close keeps the session on screen', async ({ browser }) => {
  const id = '00000000-0000-4000-8000-00000000abcf'
  const page = await open(browser, '/', (t) => runToday(t, id))
  await page.goto(`/sesion/${id}`)
  await page.getByRole('button', { name: 'Terminé' }).click()
  await failing(page, 'sessions', 'PATCH')
  await page.getByRole('button', { name: /no pude/i }).click()
  await expect(page.getByText('No se pudo guardar el cierre')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Seguir con la sesión' })).toBeVisible()
  await page.close()
})

test('a message the coach did not receive goes back to the box', async ({ browser }) => {
  const page = await open(browser, `/metas/${GOAL_IDS.salud}`)
  await page.route('**/api/plan-meta', (route) => route.abort())
  await page.getByRole('button', { name: 'Hablar con el coach' }).click()
  const dialog = page.getByRole('dialog')
  const box = dialog.getByRole('textbox').first()
  await box.fill('Esta semana no pude entrenar')
  await box.press('Enter')
  await expect(box).toHaveValue('Esta semana no pude entrenar')
  await page.close()
})

for (const { path, name } of [
  { path: '/', name: 'Today' },
  { path: '/calendario', name: 'the agenda' },
  { path: '/progreso', name: 'Progress' },
  { path: `/metas/${GOAL_IDS.finanzas}`, name: 'the goal detail' },
]) {
  test(`habits that did not load are reported on ${name} and can be retried`, async ({ browser }) => {
    const page = await open(browser, path)
    // La primera carga pudo empezar antes de instalar el fallo: se recarga con él puesto.
    const restore = await failing(page, 'habits', 'GET')
    await page.reload()
    const notice = page.getByRole('alert').filter({ hasText: 'No pudimos cargar tus hábitos' })
    await expect(notice).toBeVisible()
    restore()
    await notice.getByRole('button', { name: 'Reintentar' }).click()
    await expect(notice).toHaveCount(0)
    await page.close()
  })
}

test('what is past its time sits apart from what is left for today', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.clock.setFixedTime(new Date(`${dayOffset(0)}T17:00:00`))
  await installMocks(page, buildFixtures({ onboarded: true }), newLog())
  await page.addInitScript(
    ({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session))
      sessionStorage.setItem('logralo.backfill-v1', '1')
    },
    { key: SESSION_STORAGE_KEY, session: mockSession() },
  )
  await page.goto('/')
  const before = page.getByRole('region', { name: 'Pendiente de antes' })
  await expect(before.locator('.today-item').first()).toBeVisible()
  // Solo la lista de pendientes: lo hecho en la mañana sigue plegado debajo.
  await expect(page.locator('[data-drop="today"]').getByText(/\d am\b/)).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('pendiente-de-antes-390.png'), fullPage: true })
  await page.close()
})
