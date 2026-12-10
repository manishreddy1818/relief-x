import assert from 'node:assert/strict'
import { readAdvisory, readRouting, readWeather } from '../functions/operations/providers.ts'

Deno.test('weather requires a timestamp and all current measurements', () => {
  const current = { time: 1796864400, temperature_2m: 28.5, precipitation: 4.7, wind_speed_10m: 22 }
  assert.deepEqual(readWeather({ current }), {
    provenance: 'external', provider: 'Open-Meteo', observedAt: '2026-12-10T01:00:00.000Z',
    temperatureC: 28.5, precipitationMm: 4.7, windKph: 22,
  })
  assert.equal(readWeather({ current: { ...current, precipitation: null } }), undefined)
  assert.equal(readWeather({ current: { ...current, time: 1e30 } }), undefined)
  assert.equal(readWeather(null), undefined)
})

Deno.test('routing returns an external estimate with no road-safety fields', () => {
  const now = new Date('2026-12-10T01:00:00Z')
  assert.deepEqual(readRouting({ code: 'Ok', routes: [{ distance: 8450, duration: 740 }] }, 'r-adyar', now), {
    provenance: 'external', provider: 'OSRM', observedAt: '2026-12-10T01:00:00.000Z',
    routeId: 'r-adyar', distanceKm: 8.5, durationMin: 12,
  })
  assert.equal(readRouting({ code: 'NoRoute', routes: [] }, 'r-adyar', now), undefined)
})

function response(text: string) {
  return { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] }
}

Deno.test('model responses can supply one advisory summary and cannot change operations', () => {
  assert.deepEqual(readAdvisory(response('{"summary":"The highest-priority zone needs drinking water."}')), {
    summary: 'The highest-priority zone needs drinking water.',
  })
  assert.throws(() => readAdvisory(response('{"summary":"Water needed.","dispatchable":true}')))
  assert.throws(() => readAdvisory(response('{"summary":""}')))
  assert.throws(() => readAdvisory({ status: 'incomplete', output: [] }))
})
