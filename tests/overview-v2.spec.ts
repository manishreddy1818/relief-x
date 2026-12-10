import { expect, test } from '@playwright/test'

test('incident facts, critical alerts and the approval queue follow the exercise state', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const incident = page.getByRole('region', { name: 'Incident details' })
  await expect(incident).toContainText('Flood')
  await expect(incident).toContainText('critical')
  const critical = page.getByRole('button', { name: /^Critical alerts/ }).locator('.metric-value')
  const before = Number(await critical.innerText())

  await page.getByRole('button', { name: 'Report update', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Corridor').selectOption('Inner Ring Road')
  await dialog.getByLabel('Field report').fill('Standing water blocks this corridor in the exercise.')
  await dialog.getByRole('button', { name: 'Report & replan' }).click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(async () => Number(await critical.innerText())).toBeGreaterThan(before)

  await page.getByRole('button', { name: /^Pending approvals/ }).click()
  await expect(page.getByRole('combobox', { name: 'Filter mission status' })).toHaveValue('pending_approval')
  await page.getByRole('combobox', { name: 'Filter mission priority' }).selectOption('critical')
  await expect(page.getByRole('row').filter({ hasText: 'Velachery' }).first()).toContainText('critical')
})

test('the agent timeline expands a measured execution and its structured result', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Agent Intelligence', exact: true }).click()
  await page.getByRole('button', { name: 'Run agents' }).click()
  await expect(page.getByRole('status')).toContainText('Planning complete')
  await expect(page.getByRole('heading', { name: 'Orchestration timeline' })).toBeVisible()
  await expect(page.getByText('4/4 stages completed')).toBeVisible()

  await page.getByRole('button', { name: 'View stage record' }).nth(1).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Supply Intelligence', exact: true })).toBeVisible()
  await dialog.locator('summary').click()
  await expect(dialog.getByText('Duration', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Input summary unavailable for this record.')).toHaveCount(0)
  await expect(dialog.locator('pre')).toContainText('"depots"')
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: /^Notifications/ }).click()
  await dialog.getByRole('button', { name: /Routes reassessed/ }).click()
  await expect(dialog.getByRole('heading', { name: 'Route Intelligence', exact: true })).toBeVisible()
})

test('map layers and expansion work with the offline map', async ({ page }) => {
  await page.route('https://services.arcgisonline.com/**', (route) => route.abort())
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText(/Offline overview/)).toBeVisible()
  await page.getByRole('button', { name: 'Map layers' }).click()
  const layers = page.getByRole('group', { name: 'Map layers' })
  await expect(layers.getByRole('checkbox')).toHaveCount(6)
  await layers.getByRole('checkbox', { name: /fleet/i }).check()
  await layers.getByRole('checkbox', { name: 'Delivery destinations' }).check()
  await layers.getByRole('checkbox', { name: 'Delivery routes' }).uncheck()
  await expect(layers.getByRole('checkbox', { name: 'Road closure reports' })).toBeChecked()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await page.getByRole('button', { name: 'Reset map view' }).click()
  const panel = page.getByTestId('operation-map')
  const before = (await panel.boundingBox())!.height
  await page.getByRole('button', { name: 'Enlarge map' }).click()
  await expect(page.getByRole('button', { name: 'Close enlarged map' })).toHaveAttribute('aria-expanded', 'true')
  expect((await panel.boundingBox())!.height).toBeGreaterThan(before)
})

test('all navigation destinations fit at 320 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const nav = page.getByRole('navigation', { name: 'Primary navigation' })
  for (const item of ['Overview', 'Affected zones', 'Missions', 'Supply Network', 'Fleet', 'Agent Intelligence']) {
    await nav.getByRole('button', { name: item, exact: true }).click()
    await expect(nav.getByRole('button', { name: item, exact: true })).toHaveAttribute('aria-current', 'page')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  }
})
