import { expect, test } from '@playwright/test'
import { createScenarioState } from '../supabase/functions/_shared/relief/scenarios.ts'

test('an incomplete cached exercise falls back to the existing scenario', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('relief-x:exercise:v1:chennai-flood', JSON.stringify({ scenarioId: 'chennai-flood', revision: 4 }))
  })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Emergency Command Center' })).toBeVisible({ timeout: 3000 })
  await expect(page.getByRole('button', { name: 'Review MS-012' })).toBeVisible()
  expect(errors).toEqual([])
})

test('an incomplete route record in a cached exercise does not block startup', async ({ page }) => {
  const state = { ...createScenarioState('chennai-flood', new Date()), routes: [{}] }
  await page.addInitScript((snapshot) => {
    localStorage.setItem('relief-x:exercise:v1:chennai-flood', JSON.stringify(snapshot))
  }, state)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const map = page.getByTestId('operation-map')
  await expect(map.getByRole('button', { name: /^Guindy → Velachery,/ })).toBeVisible()
})

test('malformed geometry stays unverified and off the interactive map', async ({ page }) => {
  const state = createScenarioState('chennai-flood', new Date())
  const routes = state.routes.map((route) => route.id === 'r-velachery'
    ? { ...route, points: [['invalid', 80.2], [13.0, 80.3]] }
    : route)
  await page.addInitScript((snapshot) => {
    localStorage.setItem('relief-x:exercise:v1:chennai-flood', JSON.stringify(snapshot))
  }, { ...state, routes })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const map = page.getByTestId('operation-map')
  await expect(map.getByRole('button', { name: /^Guindy → Adyar Basin,/ })).toBeVisible()
  await expect(map.getByRole('button', { name: /^Guindy → Velachery,/ })).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: 'Missions', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: 'MS-012' }).getByText('Unverified', { exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test('a closure holds departure while the previous dispatch remains recorded', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Review MS-012' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Approve mission' }).click()
  await dialog.getByRole('button', { name: 'Record exercise dispatch' }).click()
  await expect(dialog.getByRole('button', { name: 'Mark in transit' })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Close dialog' }).click()

  await page.getByRole('button', { name: 'Report update', exact: true }).click()
  await dialog.getByLabel('Corridor').selectOption('Inner Ring Road')
  await dialog.getByLabel('Field report').fill('Standing water closed the corridor in the exercise.')
  await dialog.getByRole('button', { name: 'Report & replan' }).click()
  await expect(page.getByRole('status')).toContainText('New proposals require controller approval')

  await page.getByRole('navigation').getByRole('button', { name: 'Missions', exact: true }).click()
  await page.getByRole('button', { name: 'Review MS-012' }).click()
  await expect(dialog.getByText('Dispatched · Review', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Blocked', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Mark in transit' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Mark delivered' })).toBeEnabled()
})
