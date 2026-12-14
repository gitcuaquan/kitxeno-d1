interface CreateFeedBody {
  name?: string
  feedUrl?: string
  pollIntervalMinutes?: number
  maxItemsPerRun?: number
  syncMode?: string
  includePinLink?: boolean
  catalogConfig?: {
    country?: string
    language?: string
    defaultPrice?: string
    targets?: Array<{ accountId: string; catalogId?: string }>
  }
  targets?: unknown
}

const ALLOWED_SYNC_MODES = new Set(['pins', 'catalog', 'catalog_and_pins'])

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

  const syncMode = typeof body?.syncMode === 'string' && ALLOWED_SYNC_MODES.has(body.syncMode)
    ? body.syncMode
    : 'pins'

  const targets = normalizePublishTargets(body?.targets)
  const catalogTargets = Array.isArray(body?.catalogConfig?.targets)
    ? body.catalogConfig.targets.filter(t => t && typeof t.accountId === 'string' && t.accountId.trim())
    : []

  if (syncMode !== 'catalog' && targets.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Select at least one target Pinterest account and board.',
    })
  }
  if (syncMode === 'catalog' && catalogTargets.length === 0 && targets.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Select at least one target Pinterest account.',
    })
  }

  const includePinLink = body?.includePinLink === true
  const catalogConfigJson = syncMode === 'pins'
    ? (includePinLink ? JSON.stringify({ includePinLink: true }) : null)
    : JSON.stringify({
        country: (body?.catalogConfig?.country || 'US').trim().toUpperCase().slice(0, 2) || 'US',
        language: (body?.catalogConfig?.language || 'EN').trim().toUpperCase().slice(0, 5) || 'EN',
        defaultPrice: (body?.catalogConfig?.defaultPrice || '29.99 USD').trim(),
        includePinLink,
        targets: catalogTargets,
      })

  const db = useDB(event)
  const now = Date.now()
  const id = crypto.randomUUID()

  await db
    .prepare(
      `INSERT INTO feed_sources (
        id, user_id, name, feed_url, poll_interval_minutes, max_items_per_run,
        targets_json, sync_mode, catalog_config_json, enabled, next_run_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .bind(
      id,
      session.user.id,
      name,
      feedUrl,
      pollIntervalMinutes,
      maxItemsPerRun,
      JSON.stringify(targets),
      syncMode,
      catalogConfigJson,
      now,
      now,
      now,
    )
    .run()

  return { ok: true, id }
})
