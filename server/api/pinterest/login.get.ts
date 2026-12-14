export default defineEventHandler((event) => {
  const { appId } = getPinterestCredentials(event)
  if (!appId) {
    return sendRedirect(event, '/login?error=missing_app_id', 302)
  }

  const origin = getRequestOrigin(event)
  const redirectUri = `${origin}/api/pinterest/callback`
  const state = crypto.randomUUID()

  setCookie(event, OAUTH_STATE_COOKIE_NAME, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(event),
    path: '/',
    maxAge: 600,
  })

  const authorizeUrl = new URL('https://www.pinterest.com/oauth/')
  authorizeUrl.searchParams.set('client_id', appId)
  authorizeUrl.searchParams.set('redirect_uri', redirectUri)
  authorizeUrl.searchParams.set('response_type', 'code')
  authorizeUrl.searchParams.set('scope', PINTEREST_OAUTH_SCOPES.join(','))
  authorizeUrl.searchParams.set('state', state)

  return sendRedirect(event, authorizeUrl.toString(), 302)
})
