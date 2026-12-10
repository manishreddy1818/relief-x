import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { resolveConfig } from 'vite'
import { validatePublicSupabaseEnv } from './supabase-public-env.ts'

const hostedUrl = 'https://exercise.example.invalid'
const publishable = 'sb_publishable_example_public_fixture'
const privateFixture = ['sb', 'secret', 'example', 'private', 'fixture'].join('_')

function legacyKey(role: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return [encode({ alg: 'HS256', typ: 'JWT' }), encode({ role }), Buffer.alloc(32).toString('base64url')].join('.')
}

test('blank simulation, hosted publishable keys, and local anon keys are accepted', () => {
  validatePublicSupabaseEnv({})
  validatePublicSupabaseEnv({ VITE_SUPABASE_URL: ' ', VITE_SUPABASE_PUBLISHABLE_KEY: '', VITE_SUPABASE_ANON_KEY: '' })
  validatePublicSupabaseEnv({ VITE_SUPABASE_URL: hostedUrl, VITE_SUPABASE_PUBLISHABLE_KEY: publishable })
  for (const hostname of ['localhost', '127.0.0.1', '[::1]']) {
    validatePublicSupabaseEnv({ VITE_SUPABASE_URL: `http://${hostname}:54321`, VITE_SUPABASE_PUBLISHABLE_KEY: ' ', VITE_SUPABASE_ANON_KEY: legacyKey('anon') })
  }
})

test('incomplete or invalid browser Supabase URLs produce a value-free error', () => {
  const invalidConfigs = [
    { VITE_SUPABASE_URL: hostedUrl },
    { VITE_SUPABASE_PUBLISHABLE_KEY: publishable },
    ...['not-a-url', 'https:missing-delimiter.example', 'http://preview.example.invalid', 'https://127.evidence.invalid/#label', 'https://user@example.invalid'].map((url) => ({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: publishable })),
  ]
  for (const config of invalidConfigs) {
    assert.throws(() => validatePublicSupabaseEnv(config), (error: unknown) => error instanceof Error
      && error.message.includes('VITE_SUPABASE_URL') && Object.values(config).every((value) => !error.message.includes(value)))
  }
})

test('both browser key slots reject secret, non-anon, and malformed values', () => {
  const invalidKeys = [privateFixture, legacyKey('service_role'), legacyKey('authenticated'), 'sb_publishable_', 'unrecognised.fixture']
  for (const key of invalidKeys) {
    assert.throws(() => validatePublicSupabaseEnv({ VITE_SUPABASE_URL: hostedUrl, VITE_SUPABASE_PUBLISHABLE_KEY: key }), { message: 'VITE_SUPABASE_PUBLISHABLE_KEY requires a publishable key or legacy anon key.' })
    assert.throws(() => validatePublicSupabaseEnv({ VITE_SUPABASE_URL: hostedUrl, VITE_SUPABASE_PUBLISHABLE_KEY: publishable, VITE_SUPABASE_ANON_KEY: key }), { message: 'VITE_SUPABASE_ANON_KEY requires a publishable key or legacy anon key.' })
  }
})

async function resolveWithEnv(command: 'build' | 'serve', fixture: Record<string, string>) {
  const previous = Object.fromEntries([...Object.keys(fixture), 'NODE_ENV'].map((name) => [name, process.env[name]]))
  try {
    Object.assign(process.env, fixture)
    const root = fileURLToPath(new URL('../', import.meta.url))
    const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
    const mode = command === 'build' ? 'production' : 'development'
    return await resolveConfig({ root, configFile }, command, mode, mode)
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

test('the Vite guard fails configuration resolution before a bundle is generated', async () => {
  await assert.rejects(() => resolveWithEnv('build', {
    VITE_SUPABASE_URL: hostedUrl,
    VITE_SUPABASE_PUBLISHABLE_KEY: publishable,
    VITE_SUPABASE_ANON_KEY: privateFixture,
  }), { message: 'VITE_SUPABASE_ANON_KEY requires a publishable key or legacy anon key.' })
})

test('Vite dev resolves only the documented browser Supabase variables', async () => {
  const { env } = await resolveWithEnv('serve', {
    VITE_SUPABASE_URL: hostedUrl,
    VITE_SUPABASE_PUBLISHABLE_KEY: publishable,
    VITE_SUPABASE_ANON_KEY: legacyKey('anon'),
    VITE_SUPABASE_SERVICE_ROLE_KEY: privateFixture,
    VITE_OPENAI_API_KEY: 'private-provider-fixture',
  })
  assert.deepEqual(Object.keys(env).filter((name) => name.startsWith('VITE_')).sort(), [
    'VITE_SUPABASE_ANON_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_URL',
  ])
})

test('Vite dev rejects suffixes on any of the allowed environment prefixes', async () => {
  for (const name of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_ANON_KEY']) {
    await assert.rejects(() => resolveWithEnv('serve', {
      VITE_SUPABASE_URL: hostedUrl,
      VITE_SUPABASE_PUBLISHABLE_KEY: publishable,
      [`${name}_INTERNAL`]: privateFixture,
    }), { message: 'Use the documented browser Supabase environment variable names without suffixes.' })
  }
})
