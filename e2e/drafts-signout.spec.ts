/**
 * Cerrar sesión con texto sin guardar: avisa antes. Supabase es falso (e2e/mock.ts).
 */
import { expect, test } from '@playwright/test'
import { buildFixtures, USER } from './fixtures/data'
import { mockSession, SESSION_STORAGE_KEY } from './fixtures/session'
import { installMocks, newLog } from './mock'

test.use({ viewport: { width: 390, height: 844 } })

test('signing out from the profile warns about unsaved text', async ({ page }) => {
  await installMocks(page, buildFixtures({ onboarded: true }), newLog())
  await page.addInitScript(
    ({ key, session, userId }) => {
      localStorage.setItem(key, JSON.stringify(session))
      sessionStorage.setItem('logralo.backfill-v1', '1')
      const draft = { userId, noteId: null, goalId: null, title: '', body: 'sin guardar', items: null }
      sessionStorage.setItem('logralo.note-draft-v1', JSON.stringify([draft]))
    },
    { key: SESSION_STORAGE_KEY, session: mockSession(), userId: USER.id },
  )
  await page.goto('/perfil')

  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  const warning = page.getByRole('alertdialog')
  await expect(warning).toContainText('se borrarán de este dispositivo')
  await warning.getByRole('button', { name: 'Volver' }).click()
  await expect(warning).toHaveCount(0)
  expect(await page.evaluate((k) => localStorage.getItem(k), SESSION_STORAGE_KEY)).not.toBeNull()
})
