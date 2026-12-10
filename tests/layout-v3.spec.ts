import { expect, test } from '@playwright/test'
import { createScenarioState } from '../supabase/functions/_shared/relief/scenarios.ts'

test('the desktop command layout puts the map, alerts and approvals in the first viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('https://services.arcgisonline.com/**', (route) => route.abort())
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const map = await page.getByTestId('operation-map').boundingBox()
  const main = await page.getByRole('main').boundingBox()
  const alerts = await page.getByRole('heading', { name: 'Operational alerts' }).boundingBox()
  const approvals = await page.getByRole('button', { name: /^Pending approvals/ }).boundingBox()
  expect(map).not.toBeNull()
  expect(main).not.toBeNull()
  expect(alerts).not.toBeNull()
  expect(approvals).not.toBeNull()
  expect(map!.y).toBeLessThan(225)
  expect(map!.width / main!.width).toBeGreaterThan(0.64)
  expect(map!.width / main!.width).toBeLessThan(0.74)
  expect(alerts!.y).toBeLessThan(map!.y + 70)
  expect(approvals!.y + approvals!.height).toBeLessThan(900)
})

test('narrow command layouts bring triage above the map without overflowing', async ({ page }) => {
  await page.route('https://services.arcgisonline.com/**', (route) => route.abort())
  for (const width of [320, 390, 590, 768]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const map = await page.getByTestId('operation-map').boundingBox()
    const queue = await page.getByRole('region', { name: 'Incident triage' }).boundingBox()
    expect(map).not.toBeNull()
    expect(queue).not.toBeNull()
    expect(queue!.y + queue!.height).toBeLessThan(map!.y)
    expect(map!.y).toBeLessThan(415)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const singleLineWordmark = await page.locator('.mobile-brand .brand-type > strong').evaluate(async (wordmark) => {
      await document.fonts.ready
      return wordmark.getBoundingClientRect().height <= Number.parseFloat(getComputedStyle(wordmark).lineHeight) + 1
    })
    expect(singleLineWordmark).toBe(true)
  }
})

test('map routes become unverified when access evidence expires', async ({ page }) => {
  const checkedAt = new Date()
  const state = createScenarioState('chennai-flood', new Date(checkedAt.getTime() - (23 * 60 + 40) * 60_000))
  await page.clock.install({ time: checkedAt })
  await page.addInitScript((snapshot) => {
    localStorage.setItem(`relief-x:exercise:v1:${snapshot.scenarioId}`, JSON.stringify(snapshot))
  }, state)
  await page.route('https://services.arcgisonline.com/**', (route) => route.abort())
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const map = page.getByTestId('operation-map')
  await expect(map.getByRole('button', { name: /^Guindy → Velachery, lower assessed risk/ })).toBeVisible()

  await page.clock.fastForward(3 * 60_000)
  await expect(map.getByRole('button', { name: /^Taramani → Pallikaranai, blocked route/ })).toBeVisible()
  await expect(map.getByRole('button', { name: /^Guindy → Velachery, lower assessed risk/ })).toHaveCount(0)
  const unverified = map.getByRole('button', { name: /^Guindy → Velachery, unverified route evidence/ })
  await unverified.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Guindy → Velachery' })
  await expect(dialog.getByText('Current route-wide access evidence is required.')).toBeVisible()
  await expect(dialog.getByText('Unscored', { exact: true })).toBeVisible()
})
