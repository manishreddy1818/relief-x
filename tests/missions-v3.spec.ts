import { expect, test } from '@playwright/test'

test('mission status, route risk and review stay in view across narrow widths', async ({ page }) => {
  await page.setViewportSize({ width: 590, height: 850 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Missions', exact: true }).click()
  const row = page.getByRole('row').filter({ hasText: 'MS-012' })

  for (const width of [590, 390, 320]) {
    await page.setViewportSize({ width, height: 850 })
    for (const element of [
      row.getByText('Awaiting approval', { exact: true }),
      row.getByText('Low risk', { exact: true }),
      row.getByRole('button', { name: 'Review MS-012' }),
    ]) {
      await expect(element).toBeVisible()
      const bounds = await element.boundingBox()
      expect(bounds).not.toBeNull()
      expect(bounds!.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})

test('the inspector shows source evidence and keeps controller actions anchored', async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 650 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Review MS-012' }).click()
  const dialog = page.getByRole('dialog', { name: 'Mission MS-012' })
  const source = dialog.getByRole('region', { name: 'Route evidence' })
  await expect(source.getByText('Exercise field desk', { exact: true })).toBeVisible()
  await expect(source.getByText('Observed', { exact: true })).toBeVisible()

  const actions = dialog.getByRole('region', { name: 'Mission actions' })
  const approve = actions.getByRole('button', { name: 'Approve mission' })
  await expect(approve).toBeInViewport()
  await source.scrollIntoViewIfNeeded()
  await expect(approve).toBeInViewport()
  await expect(actions.getByRole('button', { name: 'Record exercise dispatch' })).toHaveCount(0)
})
