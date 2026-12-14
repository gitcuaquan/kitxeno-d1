export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const db = useDB(event)
  const res = await db
    .prepare('SELECT * FROM feed_sources WHERE user_id = ? ORDER BY created_at DESC')
    .bind(session.user.id)
    .all<FeedSourceRow>()

  return {
    feeds: (res.results ?? []).map((feed) => {
      let targets: PublishTargetInput[] = []
      try {
        targets = JSON.parse(feed.targets_json) as PublishTargetInput[]
      } catch {
        targets = []
      }
      let includePinLink = false
      if (feed.catalog_config_json) {
        try {
          includePinLink = JSON.parse(feed.catalog_config_json)?.includePinLink === true
        } catch {
          includePinLink = false
        }
      }
      return {
        id: feed.id,
        name: feed.name,
        feedUrl: feed.feed_url,
        pollIntervalMinutes: feed.poll_interval_minutes,
        maxItemsPerRun: feed.max_items_per_run,
        syncMode: feed.sync_mode || 'pins',
        includePinLink,
        targets,
        enabled: feed.enabled === 1,
        hasConditionalCache: Boolean(feed.etag || feed.last_modified),
        lastCheckedAt: feed.last_checked_at,
        nextRunAt: feed.next_run_at,
        lastStatus: feed.last_status,
        lastError: feed.last_error,
        publishedCount: feed.published_count,
        createdAt: feed.created_at,
      }
    }),
  }
})
