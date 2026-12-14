interface PinterestUserAccount {
  id?: string
  username?: string
  business_name?: string | null
  profile_image?: string | null
  account_type?: string | null
}

export default defineEventHandler(async (event) => {
  const existingSession = await getSessionData(event).catch(() => null)
  const errorBase = existingSession ? '/dashboard/accounts' : '/login'

  const query = getQuery(event)
  const errorParam = typeof query.error === 'string' ? query.error : ''
  if (errorParam) {
    deleteCookie(event, OAUTH_STATE_COOKIE_NAME, { path: '/' })
    return sendRedirect(event, `${errorBase}?error=${encodeURIComponent(errorParam)}`, 302)
  }

  const code = typeof query.code === 'string' ? query.code : ''
  const state = typeof query.state === 'string' ? query.state : ''
  const expectedState = getCookie(event, OAUTH_STATE_COOKIE_NAME)
  deleteCookie(event, OAUTH_STATE_COOKIE_NAME, { path: '/' })

  if (!code || !state || !expectedState || state !== expectedState) {
    return sendRedirect(event, `${errorBase}?error=invalid_state`, 302)
  }

  const { appId, appSecret } = getPinterestCredentials(event)
  if (!appId || !appSecret) {
    return sendRedirect(event, `${errorBase}?error=missing_credentials`, 302)
  }

  const origin = getRequestOrigin(event)
  const redirectUri = `${origin}/api/pinterest/callback`

  let tokenData: PinterestTokenResponse
  try {
    tokenData = await exchangePinterestToken(appId, appSecret, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    })
  } catch {
    return sendRedirect(event, `${errorBase}?error=token_exchange_failed`, 302)
  }

  if (!tokenData?.access_token) {
    return sendRedirect(event, `${errorBase}?error=token_exchange_failed`, 302)
  }

  let profile: PinterestUserAccount
  try {
    profile = await $fetch<PinterestUserAccount>('https://api.pinterest.com/v5/user_account', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
      },
    })
  } catch {
    return sendRedirect(event, `${errorBase}?error=profile_fetch_failed`, 302)
  }

  const pinterestUserId = profile.id || profile.username
  if (!pinterestUserId || !profile.username) {
    return sendRedirect(event, `${errorBase}?error=profile_incomplete`, 302)
  }

  const db = useDB(event)
  const now = Date.now()
  let targetUserId = existingSession?.user.id

  if (!targetUserId) {
    const existingLink = await db
      .prepare('SELECT user_id FROM pinterest_accounts WHERE pinterest_user_id = ? ORDER BY updated_at DESC LIMIT 1')
      .bind(pinterestUserId)
      .first<{ user_id: string }>()

    if (existingLink) {
      targetUserId = existingLink.user_id
    } else {
      targetUserId = crypto.randomUUID()
      await db
        .prepare('INSERT INTO users (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .bind(targetUserId, profile.business_name || profile.username, now, now)
        .run()
    }
  }

  const expiresAt = tokenData.expires_in ? now + tokenData.expires_in * 1000 : null
  const refreshExpiresAt = tokenData.refresh_token_expires_in
    ? now + tokenData.refresh_token_expires_in * 1000
    : null
  const accountId = crypto.randomUUID()

  await db
    .prepare(
      `INSERT INTO pinterest_accounts (
        id, user_id, pinterest_user_id, username, business_name, profile_image, account_type,
        access_token, refresh_token, token_type, scope, expires_at, refresh_token_expires_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, pinterest_user_id) DO UPDATE SET
        username = excluded.username,
        business_name = excluded.business_name,
        profile_image = excluded.profile_image,
        account_type = excluded.account_type,
        access_token = excluded.access_token,
        refresh_token = COALESCE(excluded.refresh_token, pinterest_accounts.refresh_token),
        token_type = excluded.token_type,
        scope = excluded.scope,
        expires_at = excluded.expires_at,
        refresh_token_expires_at = COALESCE(excluded.refresh_token_expires_at, pinterest_accounts.refresh_token_expires_at),
        updated_at = excluded.updated_at`,
    )
    .bind(
      accountId,
      targetUserId,
      pinterestUserId,
      profile.username,
      profile.business_name ?? null,
      profile.profile_image ?? null,
      profile.account_type ?? null,
      tokenData.access_token,
      tokenData.refresh_token ?? null,
      tokenData.token_type ?? 'bearer',
      tokenData.scope ?? PINTEREST_OAUTH_SCOPES.join(','),
      expiresAt,
      refreshExpiresAt,
      now,
      now,
    )
    .run()

  if (!existingSession) {
    await createSession(event, targetUserId)
  }

  return sendRedirect(event, `/dashboard?connected=${encodeURIComponent(profile.username)}`, 302)
})
