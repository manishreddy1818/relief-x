import { expect, test } from '@playwright/test'
import { createScenarioState } from '../supabase/functions/_shared/relief/scenarios.ts'

test('agent timeline keeps recorded outcomes, retry history and missing stages distinct', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  const started = new Date('2026-12-10T08:00:00.000Z')
  const state = createScenarioState('chennai-flood', started)
  const template = state.executions[0]
  const completedAt = new Date(started.getTime() + 8).toISOString()
  const execution = (agent: string, status: string, attempt: number) => ({
    ...template, id: `${agent}-${attempt}`, agent, status, attempt, runId: 'recorded-run',
    startedAt: started.toISOString(), completedAt, summary: `Attempt ${attempt} outcome`,
    durationMs: 8, output: { recordsReviewed: 6 },
  })
  const recorded = {
    ...state, executions: [
      execution('situation', 'retrying', 1),
      execution('situation', 'completed', 2),
      execution('supply', 'failed', 2),
      { ...execution('route', 'skipped', 1), durationMs: undefined },
    ],
  }
  await page.addInitScript((fixture) => localStorage.setItem('relief-x:exercise:v1:chennai-flood', JSON.stringify(fixture)), recorded)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Agent Intelligence', exact: true }).click()

  const timeline = page.getByRole('list', { name: 'Agent stages' })
  const stages = timeline.locator(':scope > li')
  await expect(stages).toHaveCount(4)
  const labels = (index: number) => stages.nth(index).locator('.stage-labels')
  await expect(labels(0)).toContainText('Completed')
  await expect(labels(0)).toContainText('Retried')
  await expect(labels(1)).toContainText('Failed')
  await expect(labels(1)).toContainText('Retried')
  await expect(labels(2)).toContainText('Skipped')
  await expect(labels(3)).toContainText('Unrecorded')
  await expect(stages.nth(3).getByRole('button', { name: 'View stage record' })).toHaveCount(0)
  await expect(timeline.getByRole('button', { name: 'View stage record', exact: true })).toHaveCount(3)

  const first = stages.first()
  await expect(first.locator('.stage-metadata time')).toHaveAttribute('datetime', completedAt)
  await expect(first.locator('.stage-metadata')).toContainText('8 ms')
  await first.locator('.stage-evidence > summary').click()
  const attempts = first.getByRole('list', { name: 'Recorded attempts' }).getByRole('listitem')
  await expect(attempts.nth(0)).toContainText('Attempt 1')
  await expect(attempts.nth(1)).toContainText('Attempt 2')
  await first.locator('.stage-structured-output > summary').click()
  await expect(first.locator('pre')).toContainText('"recordsReviewed": 6')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
