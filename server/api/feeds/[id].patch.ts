interface PatchFeedBody {
  enabled?: boolean
  pollIntervalMinutes?: number
  maxItemsPerRun?: number
}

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
  const existing = await db
    .prepare('SELECT * FROM feed_sources WHERE id = ? AND user_id = ? LIMIT 1')
    .bind(feedId, session.user.id)
    .first<FeedSourceRow>()

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Feed source not found.' })
  }

  const body = await readBody<PatchFeedBody>(event)
  const enabled = typeof body?.enabled === 'boolean' ? (body.enabled ? 1 : 0) : existing.enabled
  const pollIntervalMinutes = typeof body?.pollIntervalMinutes === 'number'
    ? Math.min(Math.max(Math.round(body.pollIntervalMinutes), 15), 10_080)
    : existing.poll_interval_minutes
  const maxItemsPerRun = typeof body?.maxItemsPerRun === 'number'
    ? Math.min(Math.max(Math.round(body.maxItemsPerRun), 1), 5)
    : existing.max_items_per_run

  const now = Date.now()
  await db
    .prepare(
      `UPDATE feed_sources
       SET enabled = ?, poll_interval_minutes = ?, max_items_per_run = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
    .bind(enabled, pollIntervalMinutes, maxItemsPerRun, now, feedId, session.user.id)
    .run()

  return { ok: true }
})
