import type { H3Event } from 'h3'

export const API_KEY_PREFIX = 'kx_live_'
export const ALLOWED_API_SCOPES = ['accounts:read', 'pins:read', 'pins:write'] as const
export type ApiKeyScope = (typeof ALLOWED_API_SCOPES)[number]

interface ApiKeyRow {
  id: string
  user_id: string
  scopes: string
  expires_at: number | null
  revoked_at: number | null
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Generates cryptographically random bytes encoded as lowercase hex.
 */
export function randomHex(byteLength = 24): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(byteLength)))
}

/**
 * Computes a SHA-256 hex digest for storing and verifying tokens without plaintext storage.
 */
export async function sha256Hex(rawValue: string): Promise<string> {
  const data = new TextEncoder().encode(rawValue)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return bytesToHex(new Uint8Array(digest))
}

export const hashApiKey = sha256Hex

/**
 * Generates a new random third-party API key along with its display prefix and SHA-256 hash.
 */
export async function generateApiKey(): Promise<{
  rawKey: string
  keyPrefix: string
  keyHash: string
}> {
  const rawKey = `${API_KEY_PREFIX}${randomHex(24)}`
  const keyPrefix = rawKey.slice(0, 14)
  const keyHash = await sha256Hex(rawKey)
  return { rawKey, keyPrefix, keyHash }
}

/**
 * Normalizes and validates requested API key scopes against allowed values.
 */
export function normalizeApiScopes(raw: unknown): ApiKeyScope[] {
  if (!Array.isArray(raw)) {
    return [...ALLOWED_API_SCOPES]
  }
  const allowed = new Set<string>(ALLOWED_API_SCOPES)
  const filtered = raw
    .filter((s): s is string => typeof s === 'string')
    .map(s => s.trim())
    .filter(s => allowed.has(s)) as ApiKeyScope[]

  return filtered.length > 0 ? Array.from(new Set(filtered)) : [...ALLOWED_API_SCOPES]
}

/**
 * Extracts a third-party API key from Authorization Bearer or X-API-Key headers, if present.
 */
export function extractRawApiKey(event: H3Event): string | null {
  const authHeader = getHeader(event, 'authorization')?.trim()
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim() || null
  }
  const xApiKey = getHeader(event, 'x-api-key')?.trim()
  return xApiKey || null
}

/**
 * Authenticates an API request using either a third-party API key or a browser session cookie.
 */
export async function requireWorkspaceAuth(
  event: H3Event,
  requiredScope?: ApiKeyScope,
): Promise<{ userId: string; via: 'api_key' | 'session' }> {
  const rawKey = extractRawApiKey(event)
  if (rawKey) {
    const keyHash = await hashApiKey(rawKey)
    const db = useDB(event)
    const row = await db
      .prepare(
        `SELECT id, user_id, scopes, expires_at, revoked_at
         FROM api_keys
         WHERE key_hash = ?
         LIMIT 1`,
      )
      .bind(keyHash)
      .first<ApiKeyRow>()

    const now = Date.now()
    if (!row || row.revoked_at !== null || (row.expires_at !== null && row.expires_at <= now)) {
      throw createError({ statusCode: 401, statusMessage: 'Invalid or expired API key.' })
    }

    const grantedScopes = new Set(
      row.scopes
        .split(',')
        .map(s => s.trim())
        .filter(Boolean),
    )

    if (requiredScope && !grantedScopes.has(requiredScope)) {
      throw createError({
        statusCode: 403,
        statusMessage: `API key missing required scope: ${requiredScope}`,
      })
    }

    const updatePromise = db
      .prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?')
      .bind(now, row.id)
      .run()

    const waitUntil = event.context.waitUntil || event.context.cloudflare?.context?.waitUntil
    if (typeof waitUntil === 'function') {
      waitUntil(updatePromise)
    } else {
      await updatePromise
    }

    return { userId: row.user_id, via: 'api_key' }
  }

  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  return { userId: session.user.id, via: 'session' }
}
