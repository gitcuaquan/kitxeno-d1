export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const accountId = getRouterParam(event, 'id')
  if (!accountId) {
    throw createError({ statusCode: 400, statusMessage: 'Account ID is required.' })
  }

  const db = useDB(event)
  await db
    .prepare('DELETE FROM pinterest_accounts WHERE id = ? AND user_id = ?')
    .bind(accountId, session.user.id)
    .run()

  return { ok: true }
})
