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
  const feed = await db
    .prepare('SELECT * FROM feed_sources WHERE id = ? AND user_id = ? LIMIT 1')
    .bind(feedId, session.user.id)
    .first<FeedSourceRow>()

  if (!feed) {
    throw createError({ statusCode: 404, statusMessage: 'Feed source not found.' })
  }

  const summary = await scanSingleFeed(db, getPinterestCredentials(event), feed, {
    respectCooldown: true,
  })

  return {
    ok: summary.status === 'ok' || summary.status === 'not_modified',
    summary,
  }
})
