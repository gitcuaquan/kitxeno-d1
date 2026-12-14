export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const keyId = getRouterParam(event, 'id')
  if (!keyId) {
    throw createError({ statusCode: 400, statusMessage: 'Key ID is required.' })
  }

  const db = useDB(event)
  await db
    .prepare('DELETE FROM api_keys WHERE id = ? AND user_id = ?')
    .bind(keyId, session.user.id)
    .run()

  return { ok: true }
})
