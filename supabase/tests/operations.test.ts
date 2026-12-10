import assert from 'node:assert/strict'
import { DomainError } from '../functions/_shared/relief/model.ts'
import { parseOperationRequest, readOperationRequest, requiredBearerToken } from '../functions/operations/request.ts'

const base = {
  action: 'command',
  scenarioId: 'chennai-flood',
  requestId: '00000000-0000-4000-8000-000000000021',
  expectedRevision: 0,
}

Deno.test('command requests reject client-provided actor and route provenance', () => {
  for (const input of [
    { ...base, actor: { role: 'controller' }, command: { type: 'run' } },
    { ...base, command: { type: 'road_update', corridorId: 'ecr', status: 'open', note: 'Exercise report', provenance: 'external' } },
  ]) assert.throws(() => parseOperationRequest(input), DomainError)
})

Deno.test('inventory quantity must be a nonnegative whole number', () => {
  for (const quantity of [-1, 1.8, '240']) {
    const command = { type: 'inventory_update', supplierId: 'depot-a', resource: 'water', quantity }
    assert.throws(() => parseOperationRequest({ ...base, command }), DomainError)
  }
  const command = { type: 'inventory_update', supplierId: 'depot-a', resource: 'water', quantity: 0 }
  assert.deepEqual(parseOperationRequest({ ...base, command }), { ...base, command })
})

Deno.test('road reports accept the corridor display names used in exercises', () => {
  const command = { type: 'road_update', corridorId: 'Cuttack–Paradeep Road', status: 'closed', note: 'Exercise closure' }
  assert.deepEqual(parseOperationRequest({ ...base, command }), { ...base, command })
})

Deno.test('route confirmation accepts an inspection note and leaves evidence ownership with the server', () => {
  const command = { type: 'confirm_route', routeId: 'r-velachery', note: 'Exercise corridor inspected' }
  assert.deepEqual(parseOperationRequest({ ...base, command }), { ...base, command })
  assert.throws(() => parseOperationRequest({ ...base, command: { ...command, note: '   ' } }), DomainError)
  assert.throws(() => parseOperationRequest({ ...base, command: { ...command, observedAt: '2026-12-10T01:00:00Z' } }), DomainError)
})

Deno.test('mission lifecycle commands accept only canonical IDs and validated notes', () => {
  const missionId = 'MS-012'
  for (const type of ['hold_mission', 'submit_mission', 'start_transit']) {
    const command = { type, missionId }
    assert.deepEqual(parseOperationRequest({ ...base, command }), { ...base, command })
    assert.throws(() => parseOperationRequest({ ...base, command: { ...command, status: 'approved' } }), DomainError)
  }
  for (const type of ['cancel_mission', 'fail_mission']) {
    const command = { type, missionId, note: 'Field report entered.' }
    assert.deepEqual(parseOperationRequest({ ...base, command: { ...command, note: '  Field report entered.  ' } }), { ...base, command })
    for (const update of [{ note: 'ok' }, { note: 'x'.repeat(241) }, { missionId: 'invalid mission' }]) {
      assert.throws(() => parseOperationRequest({ ...base, command: { ...command, ...update } }), DomainError)
    }
  }
})

Deno.test('command accepts only known scenarios, request UUIDs and nonnegative revisions', () => {
  for (const update of [{ scenarioId: 'unknown' }, { requestId: 'run-now' }, { expectedRevision: -1 }]) {
    assert.throws(() => parseOperationRequest({ ...base, command: { type: 'run' }, ...update }), DomainError)
  }
  const body = { action: 'snapshot', scenarioId: 'odisha-cyclone' }
  assert.deepEqual(parseOperationRequest(body), body)
})

Deno.test('only a bearer header can supply a token to Supabase Auth', () => {
  assert.equal(requiredBearerToken(new Headers({ authorization: 'Bearer auth-token' })), 'auth-token')
  for (const auth of ['Basic auth-token', 'Bearer', 'Bearer token other']) {
    assert.throws(() => requiredBearerToken(new Headers({ authorization: auth })), DomainError)
  }
  assert.throws(() => requiredBearerToken(new Headers()), DomainError)
})

const roadRequest = {
  ...base,
  command: { type: 'road_update', corridorId: 'Cuttack–Paradeep Road', status: 'open', note: 'Routine exercise report.' },
}

function sizedRoadRequest(size: number): Uint8Array {
  const encoder = new TextEncoder()
  const json = JSON.stringify(roadRequest)
  return encoder.encode(json + ' '.repeat(size - encoder.encode(json).byteLength))
}

function requestFromChunks(chunks: Uint8Array[], onCancel?: () => void): Request {
  let index = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) controller.enqueue(chunks[index++])
      else controller.close()
    },
    cancel() { onCancel?.() },
  }, { highWaterMark: 0 })
  return new Request('https://example.invalid/operations', { method: 'POST', body })
}

Deno.test('Edge accepts a UTF-8 JSON stream at the 16 KiB body limit', async () => {
  const body = sizedRoadRequest(16_384)
  const split = body.indexOf(0xe2) + 1
  const request = requestFromChunks([body.slice(0, split), body.slice(split)])
  assert.deepEqual(await readOperationRequest(request), roadRequest)
})

Deno.test('Edge stops reading an ordinary JSON body once the byte limit is crossed', async () => {
  const body = sizedRoadRequest(16_385)
  let cancelled = false
  const request = requestFromChunks([body.slice(0, 16_384), body.slice(16_384)], () => { cancelled = true })
  await assert.rejects(() => readOperationRequest(request), { name: 'DomainError', status: 413 })
  assert.equal(cancelled, true)
})

Deno.test('Edge rejects a malformed UTF-8 request as invalid JSON', async () => {
  const request = requestFromChunks([new Uint8Array([0xc3])])
  await assert.rejects(() => readOperationRequest(request), { name: 'DomainError', status: 400 })
})
