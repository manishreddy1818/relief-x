import { Buffer } from 'node:buffer'

const keyNames = ['VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_ANON_KEY'] as const
export const publicSupabaseEnvNames = ['VITE_SUPABASE_URL', ...keyNames] as const

function isPublicKey(key: string): boolean {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true

  const segments = key.split('.')
  if (segments.length !== 3 || segments.some((segment) => !/^[A-Za-z0-9_-]+$/.test(segment))) return false
  const [header, claims, signature] = segments
  try {
    const metadata = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as { alg?: unknown } | null
    const payload = JSON.parse(Buffer.from(claims, 'base64url').toString('utf8')) as { role?: unknown } | null
    return metadata?.alg === 'HS256' && payload?.role === 'anon' && Buffer.from(signature, 'base64url').length === 32
  } catch {
    return false
  }
}

function isSupabaseUrl(value: string): boolean {
  if (!/^https?:\/\/[^/\\]/i.test(value) || /[\s\\]/.test(value)) return false
  try {
    const { protocol, hostname, username, password, search, hash } = new URL(value)
    const loopback = hostname === 'localhost' || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname)
    return Boolean(hostname) && !username && !password && !search && !hash
      && (protocol === 'https:' || (protocol === 'http:' && loopback))
  } catch {
    return false
  }
}

export function validatePublicSupabaseEnv(env: Partial<Record<typeof publicSupabaseEnvNames[number], string>>): void {
  // Vite treats envPrefix entries as prefixes, including names with extra suffixes.
  if (Object.keys(env).some((name) => name.startsWith('VITE_') && !publicSupabaseEnvNames.some((allowed) => allowed === name))) {
    throw new Error('Use the documented browser Supabase environment variable names without suffixes.')
  }

  const url = env.VITE_SUPABASE_URL?.trim()
  let hasKey = false
  for (const name of keyNames) {
    const key = env[name]?.trim()
    if (!key) continue
    if (!isPublicKey(key)) throw new Error(`${name} requires a publishable key or legacy anon key.`)
    hasKey = true
  }

  if (Boolean(url) !== hasKey) throw new Error('Set VITE_SUPABASE_URL and a public Supabase key together, or leave both unset for simulation.')
  if (url && !isSupabaseUrl(url)) throw new Error('VITE_SUPABASE_URL requires an HTTPS base URL or an HTTP loopback base URL.')
}
