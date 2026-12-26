/**
 * Tareas de la semana en Hoy: anotar escribiendo, pasar a hoy, editar en la hoja
 * y cerrar la semana pasada. Supabase es falso (e2e/mock.ts).
 */
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { buildFixtures } from './fixtures/data'
import { mockSession, SESSION_STORAGE_KEY } from './fixtures/session'
import { installMocks, newLog, type PageLog } from './mock'
import { ROOT } from './paths'

// Mañana y no un día fijo: con plazo hoy la tarea pasaría a la lista del día.
const TOMORROW = new Intl.DateTimeFormat('es', { weekday: 'long' }).format(new Date(Date.now() + 86_400_000))

const SHOTS = path.join(ROOT, 'docs/diseno/2026-12-01-tareas-semana/despues')

async function open(page: Page, theme: 'claro' | 'oscuro' = 'claro'): Promise<PageLog> {
  const log = newLog()
  await installMocks(page, buildFixtures({ onboarded: true }), log)
  await page.addInitScript(
    ({ key, session, theme }) => {
      localStorage.setItem(key, JSON.stringify(session))
      localStorage.setItem('hito-theme', theme)
      localStorage.setItem('logralo.tour.organizar-ia', '1')
      sessionStorage.setItem('logralo.backfill-v1', '1')
    },
    { key: SESSION_STORAGE_KEY, session: mockSession(), theme },
  )
  await page.goto('/')
  return log
}

/** Espera a que terminen las animaciones (la hoja entrando, el aviso) antes de capturar. */
async function settle(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 5_000 })
}

/** Cuerpos de las escrituras a la tabla tasks. */
function taskWrites(page: Page, method: 'POST' | 'PATCH'): Record<string, unknown>[] {
  const bodies: Record<string, unknown>[] = []
  page.on('request', (req) => {
    if (req.method() === method && new URL(req.url()).pathname === '/rest/v1/tasks') bodies.push(req.postDataJSON())
  })
  return bodies
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 900 },
]) {
  test(`capture a week task by typing, move it to today and edit it (${viewport.width}px)`, async ({ browser }) => {
    const page = await browser.newPage({ viewport })
    const posts = taskWrites(page, 'POST')
    const patches = taskWrites(page, 'PATCH')
    const log = await open(page)
    const week = page.getByRole('region', { name: 'Esta semana' })
    await expect(week.getByText('por ubicar en 5 tareas')).toBeVisible()

    await week.getByRole('button', { name: 'Anotar una tarea para esta semana' }).click()
    const dialog = page.getByRole('dialog', { name: 'Anotar una tarea' })
    await expect(dialog.getByRole('textbox', { name: 'Tarea' })).toBeFocused()
    await dialog.getByRole('textbox', { name: 'Tarea' }).fill(`Renovar el SOAT 30 min ${TOMORROW}`)
    await expect(dialog.getByRole('button', { name: 'Quitar tiempo 30 min' })).toBeVisible()
    await expect(dialog.getByRole('radio', { name: 'Esta semana' })).toHaveAttribute('aria-checked', 'true')
    await expect(dialog.getByText(`Se anota para esta semana, 30 min, con plazo el ${TOMORROW}.`)).toBeVisible()
    if (viewport.width === 390) {
      mkdirSync(SHOTS, { recursive: true })
      await settle(page)
      await page.screenshot({ path: path.join(SHOTS, 'anotar__390__claro.png') })
    }
    await dialog.getByRole('button', { name: 'Agregar tarea' }).click()
    await expect(dialog).toBeHidden()

    await expect.poll(() => posts.length).toBe(1)
    expect(posts[0]).toMatchObject({ title: 'Renovar el SOAT', plan_date: null, duration_min: 30 })
    expect(posts[0].week_start).toEqual(expect.any(String))
    expect(posts[0].due_date).toEqual(expect.any(String))
    await expect(week.getByText('por ubicar en 6 tareas')).toBeVisible()

    await week.getByRole('button', { name: 'Hacer "Comprar el regalo de Ana" hoy' }).click()
    await expect.poll(() => patches.length).toBe(1)
    expect(patches[0]).toEqual({ plan_date: expect.any(String) })
    await expect(page.getByRole('region', { name: 'Más tarde hoy' }).getByText('Comprar el regalo de Ana')).toBeVisible()

    await page.getByRole('region', { name: 'Más tarde hoy' }).getByRole('button', { name: 'Pagar la factura del celular 15 min' }).click()
    const sheet = page.getByRole('dialog', { name: 'Tarea' })
    await expect(sheet.getByRole('button', { name: '15 min' })).toHaveAttribute('aria-pressed', 'true')
    if (viewport.width === 390) {
      await settle(page)
      await page.screenshot({ path: path.join(SHOTS, 'hoja-tarea__390__claro.png'), fullPage: false })
    }
    await sheet.getByRole('button', { name: '1 h', exact: true }).click()
    await sheet.getByRole('button', { name: 'Esta semana' }).click()
    await sheet.getByRole('button', { name: 'Guardar' }).click()
    await expect.poll(() => patches.length).toBe(2)
    expect(patches[1]).toMatchObject({ plan_date: null, start_time: null, duration_min: 60 })
    await expect(week.getByText('Pagar la factura del celular')).toBeHidden() // cae fuera de las tres primeras
    await expect(week.getByText('por ubicar en 6 tareas')).toBeVisible()

    expect(log.consoleErrors).toEqual([])
    expect(log.pageErrors).toEqual([])
    await page.close()
  })
}

test('last week leftovers come to this week without a day', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const patches = taskWrites(page, 'PATCH')
  await open(page, 'oscuro')
  const week = page.getByRole('region', { name: 'Esta semana' })
  await expect(week.getByText('1 tarea de la semana pasada')).toBeVisible()
  await week.getByRole('button', { name: 'Traer' }).click()
  await expect.poll(() => patches.length).toBe(1)
  expect(patches[0]).toMatchObject({ plan_date: null, start_time: null, week_start: expect.any(String) })
  await expect(week.getByText('1 tarea de la semana pasada')).toBeHidden()
  await expect(week.getByText('por ubicar en 6 tareas')).toBeVisible()
  await page.close()
})

test('the week view tray gives a task a day and the agenda shows it', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const patches = taskWrites(page, 'PATCH')
  const log = newLog()
  await installMocks(page, buildFixtures({ onboarded: true }), log)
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
  const tray = page.getByRole('region', { name: 'Tareas sin día' })
  await expect(tray.getByText('Sin día · 5')).toBeVisible()
  await settle(page)
  await page.screenshot({ path: path.join(SHOTS, 'agenda-semana__390__claro.png') })

  const days = tray.getByRole('group', { name: 'Elegir día para "Llamar al banco por la tarjeta"' })
  // Hoy siempre está habilitado y su día viene abierto: la tarea se ve en la agenda sea cual sea el día de la semana.
  await days.locator('.wk-tray__day--today').click()
  await expect.poll(() => patches.length).toBe(1)
  expect(patches[0]).toEqual({ plan_date: expect.any(String) })
  await expect(tray.getByText('Sin día · 4')).toBeVisible()
  await expect(page.getByRole('button', { name: /Llamar al banco por la tarjeta Tarea · 30 min/ })).toBeAttached()
  expect(log.consoleErrors).toEqual([])
  expect(log.pageErrors).toEqual([])
  await page.close()
})

/** Arrastra por el asa con el mouse, en pasos, hasta el centro de `target`. */
async function dragTo(page: Page, handle: ReturnType<Page['locator']>, target: ReturnType<Page['locator']>) {
  await handle.scrollIntoViewIfNeeded()
  const from = await handle.boundingBox()
  if (!from) throw new Error('sin caja para arrastrar')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  const start = await handle.boundingBox()
  await page.mouse.move(start!.x + start!.width / 2, start!.y + start!.height / 2 + 10, { steps: 3 })
  const end = await target.boundingBox()
  await page.mouse.move(end!.x + end!.width / 2, end!.y + Math.min(end!.height / 2, 30), { steps: 12 })
  await page.mouse.up()
}

test('dragging a week task onto today moves it and can be undone', async ({ browser }) => {
  // Alto de sobra para ver origen y destino a la vez: sin desplazamiento automático de por medio.
  const page = await browser.newPage({ viewport: { width: 1280, height: 1800 } })
  const patches = taskWrites(page, 'PATCH')
  await open(page)
  const week = page.getByRole('region', { name: 'Esta semana' })
  const later = page.getByRole('region', { name: 'Más tarde hoy' })
  const row = week.locator('[data-drag-row]').filter({ hasText: 'Comprar el regalo de Ana' })
  await dragTo(page, row.locator('.drag-handle'), later.locator('.today-list').first())
  await expect.poll(() => patches.length).toBe(1)
  expect(patches[0]).toEqual({ plan_date: expect.any(String) })
  await expect(later.getByText('Comprar el regalo de Ana')).toBeVisible()
  await page.getByRole('status').getByRole('button', { name: 'Deshacer' }).click()
  await expect.poll(() => patches.length).toBe(2)
  expect(patches[1]).toMatchObject({ plan_date: null, start_time: null })
  await expect(week.getByText('Comprar el regalo de Ana')).toBeVisible()
  await page.close()
})

test('the agenda + offers this week tasks before the empty form', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const patches = taskWrites(page, 'PATCH')
  await installMocks(page, buildFixtures({ onboarded: true }), newLog())
  await page.addInitScript(
    ({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session))
      localStorage.setItem('logralo.tour.organizar-ia', '1')
      sessionStorage.setItem('logralo.backfill-v1', '1')
    },
    { key: SESSION_STORAGE_KEY, session: mockSession() },
  )
  await page.goto('/calendario')
  await page.getByRole('button', { name: 'Agregar a la agenda' }).click()
  const sheet = page.getByRole('dialog', { name: '¿Qué agregas?' })
  const sugg = sheet.getByRole('region', { name: 'De esta semana' })
  await expect(sugg.getByRole('button', { name: /Enviar informe trimestral/ })).toBeVisible()
  await settle(page)
  await page.screenshot({ path: path.join(SHOTS, 'agregar-de-la-semana__390__claro.png') })
  await sugg.getByRole('button', { name: /Enviar informe trimestral/ }).click()
  await expect.poll(() => patches.length).toBe(1)
  expect(patches[0]).toEqual({ plan_date: expect.any(String), start_time: null })
  await expect(page.getByRole('button', { name: /Enviar informe trimestral Tarea · 1 h/ })).toBeVisible()
  await page.close()
})

test('in the week view a tray task is dragged onto today', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 1800 } })
  const patches = taskWrites(page, 'PATCH')
  await installMocks(page, buildFixtures({ onboarded: true }), newLog())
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
  const tray = page.getByRole('region', { name: 'Tareas sin día' })
  const row = tray.locator('[data-drag-row]').filter({ hasText: 'Revisar' }).first()
  await tray.getByRole('button', { name: 'Ver las 5' }).click()
  await dragTo(page, row.locator('.drag-handle'), page.locator('.wk-day--today .wk-day__head'))
  await expect.poll(() => patches.length).toBe(1)
  expect(patches[0]).toMatchObject({ plan_date: expect.any(String) })
  await expect(tray.getByText('Sin día · 4')).toBeVisible()
  await page.close()
})

async function openAgenda(page: Page, tables = buildFixtures({ onboarded: true })) {
  await installMocks(page, tables, newLog())
  await page.addInitScript(
    ({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session))
      localStorage.setItem('logralo.tour.organizar-ia', '1')
      sessionStorage.setItem('logralo.backfill-v1', '1')
    },
    { key: SESSION_STORAGE_KEY, session: mockSession() },
  )
  await page.goto('/calendario')
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 900 },
]) {
  test(`the agenda + creates a task for the week or for the day (${viewport.width}px)`, async ({ browser }) => {
    const page = await browser.newPage({ viewport })
    const posts = taskWrites(page, 'POST')
    await openAgenda(page)
    const capture = page.getByRole('dialog', { name: 'Anotar una tarea' })

    await page.getByRole('button', { name: 'Agregar a la agenda' }).click()
    await page.getByRole('dialog', { name: '¿Qué agregas?' }).getByRole('button', { name: 'Tarea', exact: true }).click()
    await capture.getByRole('textbox', { name: 'Tarea' }).fill('Llamar al banco 30 min')
    await capture.getByRole('radio', { name: 'Esta semana' }).click()
    await settle(page)
    await page.screenshot({ path: test.info().outputPath(`agenda-tarea-${viewport.width}.png`) })
    await capture.getByRole('button', { name: 'Agregar tarea' }).click()
    await expect(capture).toBeHidden()
    await expect(page.getByText('Anotada para esta semana.')).toBeVisible()
    expect(posts[0]).toMatchObject({ title: 'Llamar al banco', plan_date: null, duration_min: 30, week_start: expect.any(String) })

    await page.getByRole('button', { name: 'Agregar a la agenda' }).click()
    await page.getByRole('dialog', { name: '¿Qué agregas?' }).getByRole('button', { name: 'Tarea', exact: true }).click()
    await capture.getByRole('textbox', { name: 'Tarea' }).fill('Regar las matas')
    await expect(capture.getByRole('radio', { name: 'Hoy' })).toHaveAttribute('aria-checked', 'true')
    await capture.getByRole('button', { name: 'Agregar tarea' }).click()
    await expect(capture).toBeHidden()
    expect(posts[1]).toMatchObject({ title: 'Regar las matas', plan_date: expect.any(String) })
    await expect(page.getByRole('button', { name: /Regar las matas/ }).first()).toBeVisible()
    await page.close()
  })
}

test('on a desktop the week tray uses the full width and its titles stay readable', async ({ browser }) => {
  for (const width of [768, 1024, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    await openAgenda(page)
    await page.getByRole('button', { name: 'Semana' }).click()
    const tray = page.getByRole('region', { name: 'Tareas sin día' })
    await expect(tray.getByText('Sin día · 5')).toBeVisible()
    await settle(page)
    const week = (await page.locator('.cal-week').boundingBox())!
    expect((await tray.boundingBox())!.width).toBeCloseTo(week.width, 0)
    for (const title of await tray.locator('.wk-row__title').all()) {
      expect((await title.boundingBox())!.height).toBeLessThan(50) // dos líneas como mucho
    }
    // Con la columna angosta los días van debajo: el título no les cede el ancho.
    for (const top of await tray.locator('.wk-tray__top').all()) {
      expect((await top.boundingBox())!.width).toBeGreaterThan(250)
    }
    await page.screenshot({ path: test.info().outputPath(`bandeja-${width}.png`) })
    await page.close()
  }
})

test('the month view knows the tasks of the current week', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await openAgenda(page)
  await page.getByRole('button', { name: 'Agregar a la agenda' }).click()
  const sheet = page.getByRole('dialog', { name: '¿Qué agregas?' })
  await expect(sheet.getByText(/^Para el [a-z]/)).toBeVisible()
  await expect(sheet.getByRole('region', { name: 'De esta semana' }).getByRole('button', { name: /Enviar informe trimestral/ })).toBeVisible()
  await page.close()
})

test('an empty week tray still lets you note a task', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const posts = taskWrites(page, 'POST')
  await openAgenda(page, { ...buildFixtures({ onboarded: true }), tasks: [] })
  await page.getByRole('button', { name: 'Semana' }).click()
  const tray = page.getByRole('region', { name: 'Tareas sin día' })
  await expect(tray.getByText('Anota lo que debe salir esta semana')).toBeVisible()
  await settle(page)
  await page.screenshot({ path: test.info().outputPath('bandeja-vacia-390.png') })
  await tray.getByRole('button', { name: /Anota lo que debe salir esta semana/ }).click()
  const capture = page.getByRole('dialog', { name: 'Anotar una tarea' })
  await expect(capture.getByRole('radio', { name: 'Esta semana' })).toHaveAttribute('aria-checked', 'true')
  await capture.getByRole('textbox', { name: 'Tarea' }).fill('Renovar el SOAT')
  await capture.getByRole('button', { name: 'Agregar tarea' }).click()
  await expect(tray.getByText('Sin día · 1')).toBeVisible()
  await expect(tray.getByRole('button', { name: 'Anotar una tarea para la semana' })).toBeVisible()
  expect(posts[0]).toMatchObject({ title: 'Renovar el SOAT', plan_date: null })
  await page.close()
})

test('a task for another week is saved in that week', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const posts = taskWrites(page, 'POST')
  await openAgenda(page)
  await page.getByRole('button', { name: 'Semana' }).click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  const tray = page.getByRole('region', { name: 'Tareas sin día' })
  await tray.getByRole('button', { name: /Anota lo que debe salir esa semana/ }).click()
  const capture = page.getByRole('dialog', { name: 'Anotar una tarea' })
  await expect(capture.getByRole('radio', { name: 'Esa semana' })).toHaveAttribute('aria-checked', 'true')
  await capture.getByRole('textbox', { name: 'Tarea' }).fill('Pagar el arriendo viernes')
  await capture.getByRole('button', { name: 'Agregar tarea' }).click()
  await expect(tray.getByText('Pagar el arriendo')).toBeVisible()
  const body = posts[0] as { week_start: string; due_date: string }
  const days = (Date.parse(body.due_date) - Date.parse(body.week_start)) / 86_400_000
  expect(days).toBe(4)
  await page.close()
})

test('a failed save keeps the sheet open with the text and can be retried', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await open(page)
  let fail = true
  await page.route('**/rest/v1/tasks*', (route) => {
    if (fail && route.request().method() === 'POST') {
      return route.fulfill({
        status: 500,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify({ message: 'boom' }),
      })
    }
    return route.fallback()
  })
  await page.getByRole('region', { name: 'Esta semana' }).getByRole('button', { name: 'Anotar una tarea para esta semana' }).click()
  const capture = page.getByRole('dialog', { name: 'Anotar una tarea' })
  const input = capture.getByRole('textbox', { name: 'Tarea' })
  await input.fill('Renovar el SOAT 30 min')
  await capture.getByRole('button', { name: 'Agregar tarea' }).click()
  await expect(capture.getByRole('alert')).toBeVisible()
  await expect(input).toHaveValue('Renovar el SOAT 30 min')
  fail = false
  await capture.getByRole('button', { name: 'Agregar tarea' }).click()
  await expect(capture).toBeHidden()
  await expect(page.getByText('Anotada para esta semana.')).toBeVisible()
  await page.close()
})
