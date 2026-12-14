interface CreateFeedBody {
  name?: string
  feedUrl?: string
  pollIntervalMinutes?: number
  maxItemsPerRun?: number
  targets?: unknown
}

export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const body = await readBody<CreateFeedBody>(event)
  const name = (body?.name || '').trim()
  if (!name || name.length > 80) {
    throw createError({ statusCode: 400, statusMessage: 'Feed name is required (max 80 characters).' })
  }

  const feedUrl = validateSafeFeedUrl(body?.feedUrl || '')
  const rawInterval = typeof body?.pollIntervalMinutes === 'number' ? body.pollIntervalMinutes : 60
  const pollIntervalMinutes = Math.min(Math.max(Math.round(rawInterval), 15), 10_080)

  const rawMaxItems = typeof body?.maxItemsPerRun === 'number' ? body.maxItemsPerRun : 2
  const maxItemsPerRun = Math.min(Math.max(Math.round(rawMaxItems), 1), 5)

  const targets = normalizePublishTargets(body?.targets)
  if (targets.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Select at least one target Pinterest account and board.',
    })
  }

  const db = useDB(event)
  const now = Date.now()
  const id = crypto.randomUUID()

  await db
    .prepare(
      `INSERT INTO feed_sources (
        id, user_id, name, feed_url, poll_interval_minutes, max_items_per_run,
        targets_json, enabled, next_run_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .bind(
      id,
      session.user.id,
      name,
      feedUrl,
      pollIntervalMinutes,
      maxItemsPerRun,
      JSON.stringify(targets),
      now,
      now,
      now,
    )
    .run()

  return { ok: true, id }
})
