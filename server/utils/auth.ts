import type { H3Event } from 'h3'

export const SESSION_COOKIE_NAME = 'kitxeno_session'
export const OAUTH_STATE_COOKIE_NAME = 'kitxeno_oauth_state'
export const PINTEREST_OAUTH_SCOPES = [
  'user_accounts:read',
  'boards:read',
  'pins:read',
  'pins:write',
] as const

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000

export interface SessionUser {
  id: string
  email: string | null
  name: string | null
}

export interface PinterestAccountSummary {
  id: string
  pinterestUserId: string
  username: string
  businessName: string | null
  profileImage: string | null
  accountType: string | null
  scope: string | null
  expiresAt: number | null
  updatedAt: number
}

export interface SessionData {
  user: SessionUser
  accounts: PinterestAccountSummary[]
}

export interface PinterestTokenResponse {
  access_token: string
  refresh_token?: string
  token_type?: string
  scope?: string
  expires_in?: number
  refresh_token_expires_in?: number
}

interface SessionRow {
  user_id: string
  email: string | null
  name: string | null
  session_expires_at: number
}

interface PinterestAccountRow {
  id: string
  pinterest_user_id: string
  username: string
  business_name: string | null
  profile_image: string | null
  account_type: string | null
  scope: string | null
  expires_at: number | null
  updated_at: number
}

interface TokenRow {
  id: string
  access_token: string
  refresh_token: string | null
  expires_at: number | null
}

/**
 * Resolves the canonical origin for constructing Pinterest OAuth redirect_uri.
 */
export function getRequestOrigin(event: H3Event): string {
  const url = getRequestURL(event)
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
    return url.origin
  }
  const config = useRuntimeConfig(event)
  return (config.public.appUrl || url.origin).replace(/\/+$/, '')
}

/**
 * Returns whether cookies should set the Secure attribute for the current request.
 */
export function isSecureRequest(event: H3Event): boolean {
  const url = getRequestURL(event)
  return url.protocol === 'https:'
}

/**
 * Resolves Pinterest OAuth client credentials from runtimeConfig or Cloudflare Worker env.
 */
export function getPinterestCredentials(event: H3Event): { appId: string; appSecret: string } {
  const config = useRuntimeConfig(event)
  const cfEnv = event.context.cloudflare?.env
  const appId = config.pinterestAppId || cfEnv?.NUXT_PINTEREST_APP_ID || ''
  const appSecret = config.pinterestAppSecret || cfEnv?.NUXT_PINTEREST_APP_SECRET || ''
  return { appId, appSecret }
}

/**
 * Creates a D1 session for the given user ID and sets the HttpOnly session cookie.
 */
export async function createSession(event: H3Event, userId: string): Promise<void> {
  const db = useDB(event)
  const now = Date.now()
  const sessionId = `${crypto.randomUUID()}-${crypto.randomUUID()}`
  const expiresAt = now + SESSION_TTL_MS

  await db
    .prepare('INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(sessionId, userId, expiresAt, now)
    .run()

  setCookie(event, SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(event),
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  })
}

/**
 * Calls Pinterest v5 OAuth token endpoint with HTTP Basic authentication.
 */
export async function exchangePinterestToken(
  appId: string,
  appSecret: string,
  params: Record<string, string>,
): Promise<PinterestTokenResponse> {
  const basicToken = btoa(`${appId}:${appSecret}`)
  return await $fetch<PinterestTokenResponse>('https://api.pinterest.com/v5/oauth/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicToken}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params).toString(),
  })
}

/**
 * Returns a valid Pinterest access token for one of the user's linked Pinterest accounts.
 */
export async function getValidPinterestAccessToken(
  event: H3Event,
  userId: string,
  accountId?: string,
): Promise<string> {
  const db = useDB(event)
  const row = accountId
    ? await db
        .prepare(
          'SELECT id, access_token, refresh_token, expires_at FROM pinterest_accounts WHERE id = ? AND user_id = ? LIMIT 1',
        )
        .bind(accountId, userId)
        .first<TokenRow>()
    : await db
        .prepare(
          'SELECT id, access_token, refresh_token, expires_at FROM pinterest_accounts WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1',
        )
        .bind(userId)
        .first<TokenRow>()

  if (!row) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Connected Pinterest account not found.',
    })
  }

  const now = Date.now()
  if (!row.expires_at || row.expires_at - now > TOKEN_REFRESH_BUFFER_MS) {
    return row.access_token
  }

  if (!row.refresh_token) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Pinterest access token expired. Please reconnect this Pinterest account.',
    })
  }

  const { appId, appSecret } = getPinterestCredentials(event)
  if (!appId || !appSecret) {
    throw createError({ statusCode: 500, statusMessage: 'Pinterest credentials are not configured.' })
  }

  const refreshed = await exchangePinterestToken(appId, appSecret, {
    grant_type: 'refresh_token',
    refresh_token: row.refresh_token,
  })

  if (!refreshed.access_token) {
    throw createError({ statusCode: 401, statusMessage: 'Failed to refresh Pinterest token.' })
  }

  const expiresAt = refreshed.expires_in ? now + refreshed.expires_in * 1000 : row.expires_at
  const refreshExpiresAt = refreshed.refresh_token_expires_in
    ? now + refreshed.refresh_token_expires_in * 1000
    : null

  await db
    .prepare(
      `UPDATE pinterest_accounts
       SET access_token = ?,
           refresh_token = COALESCE(?, refresh_token),
           expires_at = ?,
           refresh_token_expires_at = COALESCE(?, refresh_token_expires_at),
           updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
    .bind(
      refreshed.access_token,
      refreshed.refresh_token ?? null,
      expiresAt,
      refreshExpiresAt,
      now,
      row.id,
      userId,
    )
    .run()

  return refreshed.access_token
}

/**
 * Loads the authenticated Kitxeno user and all linked Pinterest accounts from D1.
 */
export async function getSessionData(event: H3Event): Promise<SessionData | null> {
  const sessionId = getCookie(event, SESSION_COOKIE_NAME)
  if (!sessionId) {
    return null
  }

  const db = useDB(event)
  const now = Date.now()
  const row = await db
    .prepare(
      `SELECT
        u.id AS user_id,
        u.email,
        u.name,
        s.expires_at AS session_expires_at
      FROM sessions s
      INNER JOIN users u ON u.id = s.user_id
      WHERE s.id = ?
      LIMIT 1`,
    )
    .bind(sessionId)
    .first<SessionRow>()

  if (!row || row.session_expires_at <= now) {
    if (row) {
      await db.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run()
    }
    deleteCookie(event, SESSION_COOKIE_NAME, { path: '/' })
    return null
  }

  const accountsResult = await db
    .prepare(
      `SELECT
        id,
        pinterest_user_id,
        username,
        business_name,
        profile_image,
        account_type,
        scope,
        expires_at,
        updated_at
      FROM pinterest_accounts
      WHERE user_id = ?
      ORDER BY updated_at DESC`,
    )
    .bind(row.user_id)
    .all<PinterestAccountRow>()

  const accounts: PinterestAccountSummary[] = (accountsResult.results ?? []).map(acc => ({
    id: acc.id,
    pinterestUserId: acc.pinterest_user_id,
    username: acc.username,
    businessName: acc.business_name,
    profileImage: acc.profile_image,
    accountType: acc.account_type,
    scope: acc.scope,
    expiresAt: acc.expires_at,
    updatedAt: acc.updated_at,
  }))

  return {
    user: {
      id: row.user_id,
      email: row.email,
      name: row.name,
    },
    accounts,
  }
}

/**
 * Clears auth and OAuth state cookies on the response.
 */
export function clearAuthCookies(event: H3Event): void {
  deleteCookie(event, SESSION_COOKIE_NAME, { path: '/' })
  deleteCookie(event, OAUTH_STATE_COOKIE_NAME, { path: '/' })
}
