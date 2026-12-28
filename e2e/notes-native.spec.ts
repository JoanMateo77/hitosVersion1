/**
 * Notas en el teléfono: búsqueda en todos los lugares, deslizar una tarjeta,
 * editor a pantalla completa y teclado en pantalla. Supabase es falso.
 */
import { expect, test, type Browser, type Page } from '@playwright/test'
import { buildFixtures } from './fixtures/data'
import { mockSession, SESSION_STORAGE_KEY } from './fixtures/session'
import { installMocks, newLog } from './mock'

const INBOX_NOTE = 'Revisar precios de seguros para moto.'
const PHONE = { width: 390, height: 844 }

async function open(browser: Browser, path = '/notas') {
  const page = await browser.newPage({ viewport: PHONE, hasTouch: true })
  await installMocks(page, buildFixtures({ onboarded: true }), newLog())
  await page.addInitScript(
    ({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session))
      sessionStorage.setItem('logralo.backfill-v1', '1')
    },
    { key: SESSION_STORAGE_KEY, session: mockSession() },
  )
  await page.goto(path)
  await expect(page.locator('.note-card').first()).toBeVisible()
  return page
}

async function swipeLeft(page: Page, text: string) {
  const box = (await page.locator('.note-card', { hasText: text }).boundingBox())!
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width - 30, y)
  await page.mouse.down()
  await page.mouse.move(box.x + 60, y, { steps: 8 })
  await page.mouse.up()
}

function notePatches(page: Page) {
  const bodies: Record<string, unknown>[] = []
  page.on('request', (req) => {
    if (req.method() === 'PATCH' && new URL(req.url()).pathname === '/rest/v1/notes') bodies.push(req.postDataJSON())
  })
  return bodies
}

test('search looks in every place, not only in the open tab', async ({ browser }) => {
  const page = await open(browser)
  await page.getByRole('button', { name: 'Buscar notas' }).click()
  const field = page.getByRole('searchbox', { name: 'Buscar en todas tus notas' })
  await expect(field).toBeFocused()
  await field.fill('domingo')
  await expect(page.locator('.note-card', { hasText: 'Ruta para el domingo' })).toBeVisible()
  await expect(page.locator('.note-card', { hasText: INBOX_NOTE })).toHaveCount(0)

  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.locator('.note-card', { hasText: INBOX_NOTE })).toBeVisible()
  await page.close()
})

test('swiping a card archives it, with undo, and does not open the note', async ({ browser }) => {
  const page = await open(browser)
  const patches = notePatches(page)
  await swipeLeft(page, INBOX_NOTE)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Archivar', exact: true }).click()
  await expect(page.locator('.note-card', { hasText: INBOX_NOTE })).toHaveCount(0)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.locator('.note-card', { hasText: INBOX_NOTE })).toBeVisible()
  // Archivar no es editar: la fecha de la nota no cambia.
  await expect.poll(() => patches.length).toBe(2)
  for (const p of patches) expect(p).not.toHaveProperty('updated_at')
  await page.close()
})

test('swiping a card pins it', async ({ browser }) => {
  const page = await open(browser)
  await swipeLeft(page, INBOX_NOTE)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Fijar', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Fijadas' })).toBeVisible()
  await page.close()
})

test('the editor fills the phone, and Enter in the title goes to the text', async ({ browser }) => {
  const page = await open(browser)
  await page.getByRole('button', { name: 'Nueva nota' }).click()
  const panel = page.locator('.sheet__panel')
  await expect.poll(async () => Math.round((await panel.boundingBox())!.y)).toBeLessThan(40)
  const title = page.getByRole('textbox', { name: 'Título' })
  await title.fill('Mercado')
  await title.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Nota', exact: true })).toBeFocused()
  await page.close()
})

test('with the on-screen keyboard open, the note tools stay above it', async ({ browser }) => {
  const page = await open(browser)
  await page.getByRole('button', { name: 'Nueva nota' }).click()
  await expect(page.getByRole('textbox', { name: 'Nota', exact: true })).toBeFocused()
  // iOS encoge visualViewport, no el layout: se simula igual.
  await page.evaluate(() => {
    const vv = window.visualViewport!
    Object.defineProperty(vv, 'height', { configurable: true, get: () => 844 - 336 })
    vv.dispatchEvent(new Event('resize'))
  })
  await expect
    .poll(async () => {
      const box = (await page.getByRole('group', { name: 'Acciones de la nota' }).boundingBox())!
      return box.y + box.height
    })
    .toBeLessThanOrEqual(844 - 336)
  const listo = (await page.getByRole('button', { name: 'Listo' }).boundingBox())!
  expect(listo.y).toBeGreaterThanOrEqual(0)
  await page.close()
})

test('tapping the active tab scrolls back to the top', async ({ browser }) => {
  const page = await open(browser, '/notas?vista=goals')
  await page.locator('.screen').evaluate((el: HTMLElement) => (el.style.minHeight = '2400px'))
  await page.evaluate(() => window.scrollTo(0, 900))
  await page.getByRole('link', { name: 'Notas' }).last().click()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(page).toHaveURL(/vista=goals/)
  await page.close()
})

test('going back to a list returns to where it was', async ({ browser }) => {
  const page = await open(browser)
  await page.setViewportSize({ width: 390, height: 500 })
  await page.getByRole('link', { name: 'Hábitos' }).last().click()
  const last = page.locator('.hab-list__item').last()
  await last.scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollBy(0, 80))
  const before = await page.evaluate(() => window.scrollY)
  expect(before).toBeGreaterThan(60)
  await page.waitForTimeout(150)
  await last.getByRole('link').first().click()
  await expect(page).toHaveURL(/habitos\/.+/)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await page.goBack()
  await expect(page).toHaveURL(/habitos$/)
  await page.waitForTimeout(400)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before - 5)
  await page.close()
})

test('a list without a title starts at its first item, with no empty row above', async ({ browser }) => {
  const page = await open(browser)
  await page.getByRole('button', { name: 'Nueva lista' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.type('Comprar cinta')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Medir la mesa')
  await page.getByRole('button', { name: 'Listo' }).click()
  const card = page.locator('.note-card', { hasText: 'Comprar cinta' })
  await expect(card.locator('.note-card__count')).toHaveText('0/2')
  const count = (await card.locator('.note-card__count').boundingBox())!
  const first = (await card.locator('.note-card__text').first().boundingBox())!
  expect(Math.abs(count.y + count.height / 2 - (first.y + first.height / 2))).toBeLessThan(3)
  expect(first.x + first.width).toBeLessThanOrEqual(count.x)

  // El hueco que queda junto al contador sigue abriendo la nota.
  await card.click({ position: { x: 200, y: 26 } })
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.close()
})
