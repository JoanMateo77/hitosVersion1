/**
 * Notas con la red lenta: cerrar y volver a escribir antes de que responda el
 * guardado anterior. Supabase es falso (e2e/mock.ts).
 */
import { expect, test, type Page } from '@playwright/test'
import { buildFixtures } from './fixtures/data'
import { mockSession, SESSION_STORAGE_KEY } from './fixtures/session'
import { installMocks, newLog } from './mock'

const INBOX_NOTE = 'Revisar precios de seguros para moto.'

test.use({ viewport: { width: 390, height: 844 } })

async function open(page: Page) {
  await installMocks(page, buildFixtures({ onboarded: true }), newLog())
  await page.addInitScript(
    ({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session))
      sessionStorage.setItem('logralo.backfill-v1', '1')
    },
    { key: SESSION_STORAGE_KEY, session: mockSession() },
  )
  await page.goto('/notas')
  await expect(page.locator('.note-card').first()).toBeVisible()
}

/** Retiene las primeras `count` escrituras de notas hasta llamar a la función devuelta. */
async function delayWrites(page: Page, count = Infinity) {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  let held = 0
  await page.route('**/rest/v1/notes*', async (route) => {
    if (!['POST', 'PATCH'].includes(route.request().method()) || held >= count) return route.fallback()
    held++
    await gate
    return route.fallback()
  })
  return release
}

const dialog = (page: Page) => page.getByRole('dialog')
const body = (page: Page) => dialog(page).getByRole('textbox', { name: 'Nota' })

async function closeSheet(page: Page) {
  await dialog(page).getByRole('button', { name: 'Listo' }).click()
  await expect(dialog(page)).toHaveCount(0)
}

test('a second new note does not replace the one still being sent', async ({ page }) => {
  await open(page)
  const release = await delayWrites(page)
  for (const text of ['PRIMERA', 'SEGUNDA']) {
    await page.getByRole('button', { name: 'Nueva nota' }).click()
    await expect(body(page)).toHaveValue('')
    await body(page).fill(text)
    await closeSheet(page)
  }
  release()

  await expect(page.locator('.note-card', { hasText: 'PRIMERA' })).toHaveCount(1)
  await expect(page.locator('.note-card', { hasText: 'SEGUNDA' })).toHaveCount(1)
})

test('a late answer for the older save does not overwrite the newer text', async ({ page }) => {
  await open(page)
  const release = await delayWrites(page, 1)
  const card = page.locator('.note-card').filter({ hasText: INBOX_NOTE })
  await card.getByRole('button').first().click()
  await body(page).fill(`${INBOX_NOTE} uno`)
  await closeSheet(page)

  await card.getByRole('button').first().click()
  await expect(body(page)).toHaveValue(`${INBOX_NOTE} uno`)
  await body(page).fill(`${INBOX_NOTE} uno dos`)
  await closeSheet(page)
  // Margen para que el segundo guardado salga si no hace fila detrás del primero.
  await page.waitForTimeout(500)
  release()
  await page.waitForTimeout(500)

  await page.reload()
  await expect(page.locator('.note-card').filter({ hasText: `${INBOX_NOTE} uno dos` })).toHaveCount(1)
})
