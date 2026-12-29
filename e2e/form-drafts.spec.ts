/**
 * «Editar meta» y el editor de eventos: solo dejan borrador cuando hay cambios. Supabase es falso.
 */
import { expect, test, type Page } from '@playwright/test'
import { buildFixtures, GOAL_IDS } from './fixtures/data'
import { mockSession, SESSION_STORAGE_KEY } from './fixtures/session'
import { installMocks, newLog } from './mock'

test.use({ viewport: { width: 390, height: 844 } })

async function open(page: Page, path: string) {
  await installMocks(page, buildFixtures({ onboarded: true }), newLog())
  await page.addInitScript(
    ({ key, session }) => {
      localStorage.setItem(key, JSON.stringify(session))
      sessionStorage.setItem('logralo.backfill-v1', '1')
    },
    { key: SESSION_STORAGE_KEY, session: mockSession() },
  )
  await page.goto(path)
}

const drafts = (page: Page, prefix: string) =>
  page.evaluate((p) => Object.keys(sessionStorage).filter((k) => k.startsWith(p)).length, prefix)

test('editing a goal keeps a draft only while something changed', async ({ page }) => {
  await open(page, `/metas/${GOAL_IDS.salud}`)
  await page.getByRole('button', { name: 'Editar', exact: true }).first().click()
  const title = page.getByLabel('¿Qué quieres lograr?')
  const original = await title.inputValue()
  await expect.poll(() => drafts(page, 'logralo.goal-edit.')).toBe(0)

  await title.fill(`${original} en marzo`)
  await expect.poll(() => drafts(page, 'logralo.goal-edit.')).toBe(1)
  await title.fill(original)
  await expect.poll(() => drafts(page, 'logralo.goal-edit.')).toBe(0)
})

for (const kind of ['a new', 'an existing'] as const) {
  test(`${kind} event keeps a draft only while something changed`, async ({ page }) => {
    await open(page, '/calendario')
    if (kind === 'a new') {
      await page.getByRole('button', { name: 'Agregar a la agenda' }).click()
      await page.getByRole('button', { name: 'Evento' }).click()
    } else {
      await page.getByText('Demo de la app con amigos').click()
    }
    const title = page.getByRole('dialog').getByPlaceholder('¿Qué tienes? Ej: Clase de inglés')
    const original = await title.inputValue()
    await expect.poll(() => drafts(page, 'logralo.event-edit.')).toBe(0)

    await title.fill(`${original} con pizza`)
    await expect.poll(() => drafts(page, 'logralo.event-edit.')).toBe(1)
    await title.fill(original)
    await expect.poll(() => drafts(page, 'logralo.event-edit.')).toBe(0)
  })
}
