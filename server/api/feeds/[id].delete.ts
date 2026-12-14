export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const feedId = getRouterParam(event, 'id')
  if (!feedId) {
    throw createError({ statusCode: 400, statusMessage: 'Feed ID is required.' })
  }

  const db = useDB(event)
  await db.batch([
    db.prepare('DELETE FROM feed_seen_items WHERE feed_id = ? AND user_id = ?').bind(feedId, session.user.id),
    db.prepare('DELETE FROM feed_sources WHERE id = ? AND user_id = ?').bind(feedId, session.user.id),
  ])

  return { ok: true }
})
