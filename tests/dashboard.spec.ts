import { expect, test } from '@playwright/test'

test('switches exercises and can inspect supplies, fleets and affected zones', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Emergency Command Center' })).toBeVisible()
  await expect(page.getByText('Simulation mode', { exact: true })).toBeVisible()
  await expect(page.getByText('Adyar Basin', { exact: true }).first()).toBeVisible()

  await page.getByRole('combobox', { name: 'Scenario' }).selectOption('bhuj-earthquake')
  await expect(page.getByText('Bhuj Old City', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Supply Network', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Supply Network', exact: true })).toBeVisible()
  await expect(page.getByText('Bhuj Relief Depot', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Fleet', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Fleet' })).toBeVisible()
  await expect(page.getByText('Atlas 01', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Overview', exact: true }).click()
  await page.getByRole('button', { name: /affected zones/i }).first().click()
  await expect(page.getByRole('heading', { name: 'Affected zones' })).toBeVisible()
})

test('mobile command centre remains within the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Emergency Command Center' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Operational map' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await page.getByRole('button', { name: 'Missions', exact: true }).click()
  const status = page.getByRole('row').filter({ hasText: 'MS-012' }).getByText('Awaiting approval')
  const bounds = await status.boundingBox()
  expect(bounds).not.toBeNull()
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390)
})
