export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const linkId = getRouterParam(event, 'id')
  if (!linkId) {
    throw createError({ statusCode: 400, statusMessage: 'Link ID is required.' })
  }

  const db = useDB(event)
  await db
    .prepare('DELETE FROM quick_login_links WHERE id = ? AND user_id = ?')
    .bind(linkId, session.user.id)
    .run()

  return { ok: true }
})
