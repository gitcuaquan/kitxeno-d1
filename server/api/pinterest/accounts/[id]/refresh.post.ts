export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const accountId = getRouterParam(event, 'id')
  if (!accountId) {
    throw createError({ statusCode: 400, statusMessage: 'Account ID is required.' })
  }

  const result = await forceRefreshPinterestAccessTokenWithDb(
    useDB(event),
    getPinterestCredentials(event),
    session.user.id,
    accountId,
  )

  return {
    ok: true,
    expiresAt: result.expiresAt,
    refreshExpiresAt: result.refreshExpiresAt,
  }
})
