import type { D1Database } from '@cloudflare/workers-types'

export interface FeedSourceRow {
  id: string
  user_id: string
  name: string
  feed_url: string
  poll_interval_minutes: number
  max_items_per_run: number
  targets_json: string
  sync_mode?: string
  catalog_config_json?: string | null
  enabled: number
  etag: string | null
  last_modified: string | null
  last_checked_at: number | null
  next_run_at: number
  last_status: string | null
  last_error: string | null
  published_count: number
  created_at: number
  updated_at: number
}

export interface FeedScanSummary {
  status: 'ok' | 'not_modified' | 'rate_limited' | 'cooldown' | 'error'
  publishedItems: number
  skippedNoImage: number
  message: string
  permissionError?: boolean
}

const MIN_POLL_MINUTES = 15
const MAX_FEED_BYTES = 100 * 1024 * 1024
const DEFAULT_STREAM_COLLECT_CAP = 200
const MANUAL_SCAN_COOLDOWN_MS = 60 * 1000
const MAX_FEEDS_PER_CRON = 5

interface StreamParseOptions {
  maxCollectItems?: number
  onItem?: (item: ParsedFeedItem) => Promise<'keep' | 'skip' | 'stop'> | 'keep' | 'skip' | 'stop'
}

async function readAndParseFeedResponse(
  response: Response,
  contentType: string,
  options: StreamParseOptions = {},
): Promise<{ ok: true; parsed: ParsedFeed } | { ok: false; message: string }> {
  const maxCollectItems = options.maxCollectItems ?? DEFAULT_STREAM_COLLECT_CAP

  if (!response.body) {
    const text = await response.text()
    if (text.length > MAX_FEED_BYTES) {
      return { ok: false, message: 'Feed body exceeds 100 MB safety limit.' }
    }
    try {
      const parsed = parseFeedDocument(text, contentType)
      return { ok: true, parsed }
    } catch {
      return { ok: false, message: 'Could not parse RSS/Atom/JSON feed format.' }
    }
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let totalBytes = 0
  let buffer = ''
  let isXml: boolean | null = contentType.includes('xml') ? true : (contentType.includes('json') ? false : null)
  let header: { title: string | null; ttlMinutes: number | null; isAtom: boolean } | null = null
  const items: ParsedFeedItem[] = []
  let stoppedEarly = false

  const consumeBufferedXmlItems = async () => {
    if (!header) {
      const firstMatch = buffer.match(/<(?:item|entry)(?:[\s>])/i)
      if (!firstMatch || firstMatch.index === undefined) {
        if (buffer.length > 512 * 1024) {
          buffer = buffer.slice(-256)
        }
        return
      }
      const headerXml = buffer.slice(0, firstMatch.index)
      header = parseXmlHeader(headerXml, buffer.slice(firstMatch.index, firstMatch.index + 200))
      buffer = buffer.slice(firstMatch.index)
    }

    const openRx = header.isAtom ? /<entry(?:[\s>])/ig : /<item(?:[\s>])/ig
    const closeRx = header.isAtom ? /<\/entry>/ig : /<\/item>/ig
    let searchFrom = 0

    while (true) {
      openRx.lastIndex = searchFrom
      const openMatch = openRx.exec(buffer)
      if (!openMatch) {
        const lastLt = buffer.lastIndexOf('<')
        buffer = lastLt >= searchFrom ? buffer.slice(lastLt) : ''
        break
      }

      const itemStart = openMatch.index
      closeRx.lastIndex = itemStart + openMatch[0].length
      const closeMatch = closeRx.exec(buffer)
      if (!closeMatch) {
        buffer = buffer.slice(itemStart)
        if (buffer.length > 5 * 1024 * 1024) {
          throw new Error('XML item block exceeds 5 MB limit.')
        }
        break
      }

      const itemEnd = closeMatch.index + closeMatch[0].length
      const block = buffer.slice(itemStart, itemEnd)
      searchFrom = itemEnd

      const item = parseXmlItemBlock(block, header.isAtom)
      if (item) {
        if (options.onItem) {
          const decision = await options.onItem(item)
          if (decision === 'keep') {
            items.push(item)
          } else if (decision === 'stop') {
            stoppedEarly = true
            break
          }
        } else {
          items.push(item)
        }

        if (maxCollectItems > 0 && items.length >= maxCollectItems) {
          stoppedEarly = true
          break
        }
      }
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }

      totalBytes += value.byteLength
      if (totalBytes > MAX_FEED_BYTES) {
        await reader.cancel().catch(() => null)
        if (isXml && items.length > 0) {
          stoppedEarly = true
          break
        }
        return { ok: false, message: 'Feed body exceeds 100 MB safety limit.' }
      }

      buffer += decoder.decode(value, { stream: true })

      if (isXml === null && buffer.trimStart().length > 0) {
        isXml = !buffer.trimStart().startsWith('{')
      }

      if (isXml) {
        await consumeBufferedXmlItems()
        if (stoppedEarly) {
          await reader.cancel().catch(() => null)
          break
        }
      }
    }

    buffer += decoder.decode()
    if (isXml === null && buffer.trimStart().length > 0) {
      isXml = !buffer.trimStart().startsWith('{')
    }

    if (isXml) {
      if (!stoppedEarly && buffer.length > 0) {
        await consumeBufferedXmlItems()
      }
      if (!header) {
        header = parseXmlHeader(buffer)
      }
      return {
        ok: true,
        parsed: {
          title: header.title,
          ttlMinutes: header.ttlMinutes,
          items,
        },
      }
    }

    const parsed = parseFeedDocument(buffer, contentType)
    return { ok: true, parsed }
  } catch {
    return { ok: false, message: 'Could not parse RSS/Atom/JSON feed format.' }
  }
}

function parseRetryAfterMs(headerValue: string | null): number {
  const minBackoff = MIN_POLL_MINUTES * 60 * 1000
  const maxBackoff = 24 * 60 * 60 * 1000
  if (!headerValue) {
    return minBackoff
  }

  const seconds = Number.parseInt(headerValue, 10)
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.max(seconds * 1000, minBackoff), maxBackoff)
  }

  const dateMs = Date.parse(headerValue)
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now()
    return Math.min(Math.max(delta, minBackoff), maxBackoff)
  }

  return minBackoff
}

/**
 * Fetches and parses a public RSS/Atom/JSON feed with SSRF/size/timeout guards and conditional headers.
 */
export async function fetchAndParseFeed(
  feedUrl: string,
  options: {
    etag?: string | null
    lastModified?: string | null
    maxCollectItems?: number
    onItem?: StreamParseOptions['onItem']
  } = {},
): Promise<
  | { kind: 'not_modified' }
  | { kind: 'rate_limited'; status: number; backoffMs: number; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; parsed: ParsedFeed; etag: string | null; lastModified: string | null }
> {
  const safeUrl = validateSafeFeedUrl(feedUrl)
  const headers: Record<string, string> = {
    'User-Agent': 'KitxenoFeedBot/1.0 (+https://kitxeno.com)',
    Accept: 'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, application/json;q=0.9',
  }
  if (options.etag) {
    headers['If-None-Match'] = options.etag
  }
  if (options.lastModified) {
    headers['If-Modified-Since'] = options.lastModified
  }

  let response: Response
  try {
    response = await fetch(safeUrl, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(45_000),
    })
  } catch (err: unknown) {
    return { kind: 'error', message: (err as Error)?.message || 'Failed to reach feed URL.' }
  }

  if (response.status === 304) {
    return { kind: 'not_modified' }
  }

  if (response.status === 429 || response.status === 503) {
    const backoffMs = parseRetryAfterMs(response.headers.get('Retry-After'))
    return {
      kind: 'rate_limited',
      status: response.status,
      backoffMs,
      message: `Origin returned HTTP ${response.status}; backing off for ${Math.round(backoffMs / 60000)}m.`,
    }
  }

  if (!response.ok) {
    return { kind: 'error', message: `Feed returned HTTP ${response.status}.` }
  }

  const contentType = response.headers.get('content-type') || ''
  const parsedRes = await readAndParseFeedResponse(response, contentType, {
    maxCollectItems: options.maxCollectItems,
    onItem: options.onItem,
  })
  if (!parsedRes.ok) {
    return { kind: 'error', message: parsedRes.message }
  }

  return {
    kind: 'ok',
    parsed: parsedRes.parsed,
    etag: response.headers.get('etag'),
    lastModified: response.headers.get('last-modified'),
  }
}

/**
 * Fetches a feed URL for preview and enriches each product item with its lock status per account.
 */
export async function previewFeedForUser(
  db: D1Database,
  userId: string,
  feedUrl: string,
  mode: 'pins' | 'catalog' = 'pins',
) {
  const seenPreviewImages = new Set<string>()
  const fetched = await fetchAndParseFeed(feedUrl, {
    maxCollectItems: 50,
    onItem: async (item) => {
      if (mode === 'pins' && item.imageUrl) {
        const imgSig = normalizeProductUrl(item.imageUrl)
        if (seenPreviewImages.has(imgSig)) {
          return 'skip'
        }
        seenPreviewImages.add(imgSig)
      }
      return 'keep'
    },
  })
  if (fetched.kind !== 'ok') {
    throw createError({
      statusCode: fetched.kind === 'rate_limited' ? 429 : 400,
      statusMessage: fetched.kind === 'not_modified' ? 'Feed not modified.' : fetched.message,
    })
  }

  const locksRes = await db
    .prepare(
      `SELECT product_key, image_url, pinterest_user_id, pinterest_account_id, account_username, board_name, pinterest_pin_id
       FROM published_products
       WHERE user_id = ?`,
    )
    .bind(userId)
    .all<{
      product_key: string
      image_url: string
      pinterest_user_id: string
      pinterest_account_id: string | null
      account_username: string
      board_name: string | null
      pinterest_pin_id: string | null
    }>()

  type LockEntry = {
    pinterestUserId: string
    accountId: string | null
    accountUsername: string
    boardName: string | null
    pinterestPinId: string | null
  }
  const locksByProductKey = new Map<string, LockEntry[]>()
  const locksByImageUrl = new Map<string, LockEntry[]>()

  for (const row of locksRes.results ?? []) {
    const entry: LockEntry = {
      pinterestUserId: row.pinterest_user_id,
      accountId: row.pinterest_account_id,
      accountUsername: row.account_username,
      boardName: row.board_name,
      pinterestPinId: row.pinterest_pin_id,
    }
    const list = locksByProductKey.get(row.product_key) ?? []
    list.push(entry)
    locksByProductKey.set(row.product_key, list)

    if (row.image_url) {
      const imgKey = normalizeProductUrl(row.image_url)
      const imgList = locksByImageUrl.get(imgKey) ?? []
      if (!imgList.some(x => x.pinterestUserId === entry.pinterestUserId)) {
        imgList.push(entry)
        locksByImageUrl.set(imgKey, imgList)
      }
    }
  }

  const items = await Promise.all(
    fetched.parsed.items.slice(0, 50).map(async (item) => {
      const productKey = await computeProductKey(item.link, item.imageUrl || item.guid)
      const directLocks = locksByProductKey.get(productKey) ?? []
      const imgLocks = item.imageUrl ? (locksByImageUrl.get(normalizeProductUrl(item.imageUrl)) ?? []) : []
      const mergedLocks = directLocks.length > 0 ? directLocks : imgLocks
      return {
        guid: item.guid,
        itemId: item.itemId,
        itemGroupId: item.itemGroupId,
        title: item.title,
        link: item.link,
        description: item.description,
        imageUrl: item.imageUrl,
        price: item.price,
        availability: item.availability,
        brand: item.brand,
        color: item.color,
        size: item.size,
        productKey,
        lockedAccounts: mergedLocks,
      }
    }),
  )

  return {
    feedTitle: fetched.parsed.title,
    ttlMinutes: fetched.parsed.ttlMinutes,
    items,
  }
}

/**
 * Publishes selected (or latest unpublished) products from a feed URL to specified Pinterest accounts.
 */
export async function publishFromFeedUrl(
  db: D1Database,
  creds: { appId: string; appSecret: string },
  userId: string,
  input: {
    feedUrl: string
    targets: PublishTargetInput[]
    productKeys?: string[]
    maxItems?: number
    includeLink?: boolean
  },
) {
  if (input.targets.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Select at least one target Pinterest account and board.',
    })
  }

  const maxItems = Math.min(Math.max(Math.round(input.maxItems ?? 2), 1), 5)
  const wantedKeys = input.productKeys && input.productKeys.length > 0
    ? new Set(input.productKeys)
    : null

  const seenDirectImages = new Set<string>()
  const fetched = await fetchAndParseFeed(input.feedUrl, {
    maxCollectItems: wantedKeys ? wantedKeys.size : maxItems * 4,
    onItem: async (item) => {
      if (!item.imageUrl) {
        return 'skip'
      }
      if (wantedKeys) {
        const pk = await computeProductKey(item.link, item.imageUrl)
        return wantedKeys.has(pk) ? 'keep' : 'skip'
      }
      const imgSig = normalizeProductUrl(item.imageUrl)
      if (seenDirectImages.has(imgSig)) {
        return 'skip'
      }
      seenDirectImages.add(imgSig)
      return 'keep'
    },
  })
  if (fetched.kind !== 'ok') {
    throw createError({
      statusCode: fetched.kind === 'rate_limited' ? 429 : 400,
      statusMessage: fetched.kind === 'not_modified' ? 'Feed not modified.' : fetched.message,
    })
  }

  const itemResults: Array<{
    title: string
    productKey: string
    pinId: string
    results: PublishAttemptResult[]
  }> = []

  const processedBatchImages = new Set<string>()
  for (const item of fetched.parsed.items) {
    if (itemResults.length >= maxItems) {
      break
    }
    if (!item.imageUrl) {
      continue
    }

    const imgSig = normalizeProductUrl(item.imageUrl)
    if (processedBatchImages.has(imgSig)) {
      continue
    }
    processedBatchImages.add(imgSig)

    const productKey = await computeProductKey(item.link, item.imageUrl)
    if (wantedKeys && !wantedKeys.has(productKey)) {
      continue
    }

    let pin = await db
      .prepare('SELECT * FROM pin_drafts WHERE user_id = ? AND (product_key = ? OR image_url = ?) LIMIT 1')
      .bind(userId, productKey, item.imageUrl)
      .first<PinDraftRow>()

    const now = Date.now()
    const targetPinLink = input.includeLink === true ? item.link : null
    if (!pin) {
      pin = {
        id: crypto.randomUUID(),
        user_id: userId,
        title: item.title,
        description: item.description,
        link: targetPinLink,
        image_url: item.imageUrl,
        alt_text: item.title,
        product_key: productKey,
        created_at: now,
        updated_at: now,
      }

      await db
        .prepare(
          `INSERT INTO pin_drafts (
            id, user_id, title, description, link, image_url, alt_text, product_key, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          pin.id,
          pin.user_id,
          pin.title,
          pin.description,
          pin.link,
          pin.image_url,
          pin.alt_text,
          pin.product_key,
          pin.created_at,
          pin.updated_at,
        )
        .run()
    } else if (!targetPinLink && pin.link) {
      pin = { ...pin, link: null, updated_at: now }
      await db
        .prepare('UPDATE pin_drafts SET link = NULL, updated_at = ? WHERE id = ? AND user_id = ?')
        .bind(now, pin.id, userId)
        .run()
    }

    const results = await publishPinToTargetsWithDb(db, creds, userId, pin, input.targets)
    itemResults.push({
      title: item.title,
      productKey,
      pinId: pin.id,
      results,
    })

    if (results.some(r => r.permissionError || isPinterestPermissionError(r.errorMessage))) {
      break
    }

    if (results.some(r => r.linkBlocked || isPinterestBlockedLinkError(r.errorMessage))) {
      break
    }

    if (results.some(r => r.errorMessage?.toLowerCase().includes('rate') || r.errorMessage?.includes('429'))) {
      break
    }
  }

  return {
    ok: true,
    processedCount: itemResults.length,
    items: itemResults,
  }
}

/**
 * Fetches a single feed using conditional HTTP headers, respects rate limits/TTL, and publishes new items.
 */
export async function scanSingleFeed(
  db: D1Database,
  creds: { appId: string; appSecret: string },
  feed: FeedSourceRow,
  options: { respectCooldown?: boolean } = {},
): Promise<FeedScanSummary> {
  const now = Date.now()
  if (
    options.respectCooldown
    && feed.last_checked_at
    && now - feed.last_checked_at < MANUAL_SCAN_COOLDOWN_MS
  ) {
    const waitSeconds = Math.ceil((MANUAL_SCAN_COOLDOWN_MS - (now - feed.last_checked_at)) / 1000)
    return {
      status: 'cooldown',
      publishedItems: 0,
      skippedNoImage: 0,
      message: `Please wait ${waitSeconds}s before scanning this feed again (feed limit protection).`,
    }
  }

  const syncMode = feed.sync_mode || 'pins'
  const shouldPublishPins = syncMode === 'pins' || syncMode === 'catalog_and_pins'
  const shouldSyncCatalog = syncMode === 'catalog' || syncMode === 'catalog_and_pins'

  let catalogConfig: {
    country?: string
    language?: string
    defaultPrice?: string
    includePinLink?: boolean
    targets?: Array<{ accountId: string; catalogId?: string }>
  } = {}
  if (feed.catalog_config_json) {
    try {
      catalogConfig = JSON.parse(feed.catalog_config_json)
    } catch {
      catalogConfig = {}
    }
  }
  const includePinLink = catalogConfig.includePinLink === true

  let parsedTargets: PublishTargetInput[] = []
  try {
    parsedTargets = normalizePublishTargets(JSON.parse(feed.targets_json))
  } catch {
    parsedTargets = []
  }

  const maxItems = Math.min(Math.max(feed.max_items_per_run, 1), 5)
  const seenRows = await db
    .prepare("SELECT item_key FROM feed_seen_items WHERE feed_id = ? AND status != 'failed'")
    .bind(feed.id)
    .all<{ item_key: string }>()
  const seenKeys = new Set((seenRows.results ?? []).map(r => r.item_key))
  const seenStreamImages = new Set<string>()

  const baseIntervalMs = Math.max(feed.poll_interval_minutes, MIN_POLL_MINUTES) * 60 * 1000
  const fetched = await fetchAndParseFeed(feed.feed_url, {
    etag: feed.etag,
    lastModified: feed.last_modified,
    maxCollectItems: Math.max(maxItems * 10, 40),
    onItem: async (item) => {
      const itemKey = await sha256Hex(item.guid)
      if (seenKeys.has(itemKey)) {
        return 'skip'
      }
      if (shouldPublishPins && !shouldSyncCatalog && item.imageUrl) {
        const imgSig = normalizeProductUrl(item.imageUrl)
        if (seenStreamImages.has(imgSig)) {
          return 'skip'
        }
        seenStreamImages.add(imgSig)
      }
      return 'keep'
    },
  })

  if (fetched.kind === 'not_modified') {
    await db
      .prepare(
        `UPDATE feed_sources
         SET last_checked_at = ?, next_run_at = ?, last_status = 'not_modified', last_error = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .bind(now, now + baseIntervalMs, now, feed.id)
      .run()
    return {
      status: 'not_modified',
      publishedItems: 0,
      skippedNoImage: 0,
      message: 'Feed unchanged (304 Not Modified).',
    }
  }

  if (fetched.kind === 'rate_limited') {
    await db
      .prepare(
        `UPDATE feed_sources
         SET last_checked_at = ?, next_run_at = ?, last_status = 'rate_limited', last_error = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(now, now + fetched.backoffMs, fetched.message, now, feed.id)
      .run()
    return { status: 'rate_limited', publishedItems: 0, skippedNoImage: 0, message: fetched.message }
  }

  if (fetched.kind === 'error') {
    await db
      .prepare(
        `UPDATE feed_sources
         SET last_checked_at = ?, next_run_at = ?, last_status = 'error', last_error = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(now, now + baseIntervalMs, fetched.message, now, feed.id)
      .run()
    return { status: 'error', publishedItems: 0, skippedNoImage: 0, message: fetched.message }
  }

  const parsed = fetched.parsed
  const effectiveIntervalMs = parsed.ttlMinutes
    ? Math.max(baseIntervalMs, parsed.ttlMinutes * 60 * 1000)
    : baseIntervalMs

  const newEtag = fetched.etag || feed.etag
  const newLastModified = fetched.lastModified || feed.last_modified

  let publishedItems = 0
  let attemptedItems = 0
  let failedItems = 0
  let skippedNoImage = 0
  let pinterestRateLimited = false
  let permissionErrorMessage: string | null = null
  let linkBlockedMessage: string | null = null
  let lastFailMessage: string | null = null
  const batchPinImages = new Set<string>()
  const catalogBatchItems: Array<{
    item_id: string
    attributes: {
      title: string
      description: string
      link: string
      image_link: string
      price: string
      availability: 'in stock' | 'out of stock' | 'preorder'
      item_group_id?: string
      brand?: string
      color?: string
      size?: string
    }
  }> = []

  for (const item of parsed.items) {
    if (
      publishedItems >= maxItems
      || attemptedItems >= maxItems
      || pinterestRateLimited
      || permissionErrorMessage
      || linkBlockedMessage
    ) {
      break
    }

    const itemKey = await sha256Hex(item.guid)
    if (seenKeys.has(itemKey)) {
      continue
    }
    seenKeys.add(itemKey)

    if (!item.imageUrl) {
      skippedNoImage++
      await db
        .prepare(
          `INSERT OR IGNORE INTO feed_seen_items (id, feed_id, user_id, item_key, item_title, item_link, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'skipped_no_image', ?)`,
        )
        .bind(crypto.randomUUID(), feed.id, feed.user_id, itemKey, item.title, item.link, now)
        .run()
      continue
    }

    if (shouldSyncCatalog) {
      catalogBatchItems.push({
        item_id: item.itemId,
        attributes: {
          title: item.title,
          description: item.description || item.title,
          link: item.link || feed.feed_url,
          image_link: item.imageUrl,
          price: item.price || catalogConfig.defaultPrice || '29.99 USD',
          availability: item.availability,
          ...(item.itemGroupId ? { item_group_id: item.itemGroupId } : {}),
          ...(item.brand ? { brand: item.brand } : {}),
          ...(item.color ? { color: item.color } : {}),
          ...(item.size ? { size: item.size } : {}),
        },
      })
    }

    if (!shouldPublishPins || parsedTargets.length === 0) {
      if (shouldSyncCatalog) {
        publishedItems++
        await db
          .prepare(
            `INSERT OR IGNORE INTO feed_seen_items (id, feed_id, user_id, item_key, item_title, item_link, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'catalog_queued', ?)`,
          )
          .bind(crypto.randomUUID(), feed.id, feed.user_id, itemKey, item.title, item.link, now)
          .run()
      }
      continue
    }

    const imgSig = normalizeProductUrl(item.imageUrl)
    if (batchPinImages.has(imgSig)) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO feed_seen_items (id, feed_id, user_id, item_key, item_title, item_link, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'variant_skipped', ?)`,
        )
        .bind(crypto.randomUUID(), feed.id, feed.user_id, itemKey, item.title, item.link, now)
        .run()
      continue
    }
    batchPinImages.add(imgSig)

    const productKey = await computeProductKey(item.link, item.imageUrl)
    let pin = await db
      .prepare('SELECT * FROM pin_drafts WHERE user_id = ? AND (product_key = ? OR image_url = ?) LIMIT 1')
      .bind(feed.user_id, productKey, item.imageUrl)
      .first<PinDraftRow>()

    const targetPinLink = includePinLink ? item.link : null
    if (!pin) {
      pin = {
        id: crypto.randomUUID(),
        user_id: feed.user_id,
        title: item.title,
        description: item.description,
        link: targetPinLink,
        image_url: item.imageUrl,
        alt_text: item.title,
        product_key: productKey,
        created_at: now,
        updated_at: now,
      }

      await db
        .prepare(
          `INSERT INTO pin_drafts (
            id, user_id, title, description, link, image_url, alt_text, product_key, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          pin.id,
          pin.user_id,
          pin.title,
          pin.description,
          pin.link,
          pin.image_url,
          pin.alt_text,
          pin.product_key,
          pin.created_at,
          pin.updated_at,
        )
        .run()
    } else if (!targetPinLink && pin.link) {
      pin = { ...pin, link: null, updated_at: now }
      await db
        .prepare('UPDATE pin_drafts SET link = NULL, updated_at = ? WHERE id = ? AND user_id = ?')
        .bind(now, pin.id, feed.user_id)
        .run()
    }

    const results = await publishPinToTargetsWithDb(db, creds, feed.user_id, pin, parsedTargets)
    const okCount = results.filter(r => r.status === 'published').length
    const failCount = results.filter(r => r.status === 'failed').length
    const skippedCount = results.filter(r => r.status === 'skipped').length
    const itemStatus = okCount > 0
      ? (failCount > 0 ? 'partial' : 'published')
      : (skippedCount > 0 && failCount === 0 ? 'already_published' : 'failed')

    if (okCount > 0 || failCount > 0) {
      attemptedItems++
    }

    const permFail = results.find(r => r.permissionError || isPinterestPermissionError(r.errorMessage))
    if (permFail) {
      permissionErrorMessage = permFail.errorMessage || "Missing Pinterest permission (Missing: ['boards:write']). Reconnect Pinterest on Dashboard > Accounts."
    }

    const linkFail = results.find(r => r.linkBlocked || isPinterestBlockedLinkError(r.errorMessage))
    if (linkFail) {
      linkBlockedMessage = linkFail.errorMessage || 'Pinterest blocked this link because it may lead to spam.'
    }

    if (failCount > 0) {
      failedItems++
      lastFailMessage = results.find(r => r.status === 'failed')?.errorMessage || lastFailMessage
    }

    if (results.some(r => r.errorMessage?.toLowerCase().includes('rate') || r.errorMessage?.includes('429'))) {
      pinterestRateLimited = true
    }

    await db
      .prepare(
        `INSERT INTO feed_seen_items (id, feed_id, user_id, item_key, item_title, item_link, pin_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(feed_id, item_key) DO UPDATE SET
           item_title = excluded.item_title,
           item_link = excluded.item_link,
           pin_id = COALESCE(excluded.pin_id, feed_seen_items.pin_id),
           status = excluded.status,
           created_at = excluded.created_at`,
      )
      .bind(crypto.randomUUID(), feed.id, feed.user_id, itemKey, item.title, item.link, pin.id, itemStatus, now)
      .run()

    if (okCount > 0) {
      publishedItems++
    }
  }

  if (shouldSyncCatalog && catalogBatchItems.length > 0) {
    const catalogTargets = catalogConfig.targets?.length
      ? catalogConfig.targets
      : parsedTargets.map(t => ({ accountId: t.accountId }))
    const seenAcc = new Set<string>()
    for (const ct of catalogTargets) {
      if (!ct.accountId || seenAcc.has(ct.accountId)) {
        continue
      }
      seenAcc.add(ct.accountId)
      await pushCatalogBatchWithDb(db, creds, feed.user_id, {
        accountId: ct.accountId,
        catalogId: ct.catalogId,
        catalogType: 'RETAIL',
        country: catalogConfig.country || 'US',
        language: catalogConfig.language || 'EN',
        operation: 'UPSERT',
        items: catalogBatchItems,
      }).catch(() => null)
    }
  }

  const finalStatus: FeedScanSummary['status'] = (permissionErrorMessage || linkBlockedMessage)
    ? 'error'
    : (pinterestRateLimited
        ? 'rate_limited'
        : (publishedItems === 0 && failedItems > 0 ? 'error' : 'ok'))
  const finalError = permissionErrorMessage
    ? permissionErrorMessage
    : (linkBlockedMessage
        ? linkBlockedMessage
        : (pinterestRateLimited
            ? 'Paused remaining items due to Pinterest rate limit.'
            : (publishedItems === 0 && failedItems > 0 ? (lastFailMessage || 'Failed to publish pins.') : null)))

  await db
    .prepare(
      `UPDATE feed_sources
       SET etag = ?,
           last_modified = ?,
           last_checked_at = ?,
           next_run_at = ?,
           last_status = ?,
           last_error = ?,
           published_count = published_count + ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      newEtag,
      newLastModified,
      now,
      now + effectiveIntervalMs,
      finalStatus,
      finalError,
      publishedItems,
      now,
      feed.id,
    )
    .run()

  return {
    status: finalStatus,
    publishedItems,
    skippedNoImage,
    permissionError: Boolean(permissionErrorMessage),
    message: permissionErrorMessage
      ? `Permission error: ${permissionErrorMessage}`
      : (linkBlockedMessage
          ? `Link blocked by Pinterest: ${linkBlockedMessage}`
          : (pinterestRateLimited
              ? `Published ${publishedItems} pin(s) before pausing for Pinterest rate limit.`
              : (publishedItems === 0 && failedItems > 0
                  ? `Failed ${failedItems} pin(s): ${lastFailMessage || 'See pin log for details.'}`
                  : `Scanned feed: published ${publishedItems} new pin(s), skipped ${skippedNoImage} without image.`))),
  }
}

/**
 * Processes due enabled feeds within a bounded per-invocation budget for Cloudflare Cron Triggers.
 */
export async function processDueFeeds(
  db: D1Database,
  creds: { appId: string; appSecret: string },
): Promise<void> {
  const now = Date.now()
  const dueRes = await db
    .prepare(
      `SELECT *
       FROM feed_sources
       WHERE enabled = 1 AND next_run_at <= ?
       ORDER BY next_run_at ASC
       LIMIT ?`,
    )
    .bind(now, MAX_FEEDS_PER_CRON)
    .all<FeedSourceRow>()

  for (const feed of dueRes.results ?? []) {
    await scanSingleFeed(db, creds, feed, { respectCooldown: false })
  }
}
