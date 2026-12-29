/**
 * Detalle de meta en el teléfono: al llegar al final, el botón flotante no tapa nada.
 */
import { expect, test } from '@playwright/test'
import { buildFixtures, GOAL_IDS } from './fixtures/data'
import { mockSession, SESSION_STORAGE_KEY } from './fixtures/session'
import { installMocks, newLog } from './mock'

test.use({ viewport: { width: 390, height: 844 } })

/** 34px: la barra de inicio de un iPhone, que Chromium no simula. */
for (const safeBottom of [0, 34]) {
  test(`the end of a goal stays clear of the floating button (safe area ${safeBottom}px)`, async ({ page }) => {
    await installMocks(page, buildFixtures({ onboarded: true }), newLog())
    await page.addInitScript(
      ({ key, session }) => {
        localStorage.setItem(key, JSON.stringify(session))
        sessionStorage.setItem('logralo.backfill-v1', '1')
      },
      { key: SESSION_STORAGE_KEY, session: mockSession() },
    )
    await page.goto(`/metas/${GOAL_IDS.salud}`)
    const fab = page.locator('.coach-btn--fab')
    await expect(fab).toBeVisible()
    await page.evaluate((px) => document.documentElement.style.setProperty('--safe-bottom', `${px}px`, 'important'), safeBottom)

    const last = page.getByRole('button', { name: 'Eliminar meta' })
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, 20_000)
        const end = await page.locator('.goal-detail').evaluate((screen) =>
          Math.max(...[...screen.querySelectorAll('button:not(.coach-btn, .coach-bubble)')].map((b) => b.getBoundingClientRect().bottom)),
        )
        return Math.round((await fab.boundingBox())!.y - end)
      })
      .toBeGreaterThanOrEqual(0)
    await expect(last).toBeVisible()
  })
}
