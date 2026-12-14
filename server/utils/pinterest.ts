import type { D1Database } from '@cloudflare/workers-types'
import type { H3Event } from 'h3'

export interface PinDraftRow {
  id: string
  user_id: string
  title: string
  description: string | null
  link: string | null
  image_url: string
  alt_text: string | null
  product_key: string | null
  created_at: number
  updated_at: number
}

export interface PinPublicationRow {
  id: string
  pin_id: string
  user_id: string
  pinterest_account_id: string | null
  account_username: string
  board_id: string
  board_name: string | null
  pinterest_pin_id: string | null
  status: 'published' | 'failed'
  error_message: string | null
  published_at: number | null
  created_at: number
}

export interface PublishedProductRow {
  id: string
  user_id: string
  product_key: string
  pinterest_user_id: string
  pinterest_account_id: string | null
  account_username: string
  board_id: string
  board_name: string | null
  pin_id: string | null
  pinterest_pin_id: string | null
  product_title: string
  product_link: string | null
  image_url: string
  published_at: number
}

export interface PublishTargetInput {
  accountId: string
  boardId: string
  boardName?: string
}

export interface PublishAttemptResult {
  accountId: string
  accountUsername: string
  boardId: string
  boardName: string | null
  status: 'published' | 'failed' | 'skipped'
  pinterestPinId: string | null
  errorMessage: string | null
  permissionError?: boolean
  linkBlocked?: boolean
}

/**
 * Returns true when a Pinterest API error indicates missing OAuth scopes (e.g. Missing: ['boards:write']).
 */
export function isPinterestPermissionError(message: string | null | undefined): boolean {
  if (!message) {
    return false
  }
  return /boards:write|sufficient permissions|correct set of scopes|missing:\s*\[/i.test(message)
}

/**
 * Returns true when Pinterest's spam filter rejects the destination/media link.
 */
export function isPinterestBlockedLinkError(message: string | null | undefined): boolean {
  if (!message) {
    return false
  }
  return /blocked this link|lead to spam/i.test(message)
}

export interface CreatePinInput {
  title?: string
  description?: string
  link?: string
  imageUrl?: string
  altText?: string
  targets?: unknown
}

/**
 * Validates that a string is a well-formed http(s) URL.
 */
export function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Normalizes a product or image URL by stripping UTM/click tracking params and trailing slashes.
 */
export function normalizeProductUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim())
    u.hostname = u.hostname.toLowerCase()
    u.hash = ''
    for (const key of Array.from(u.searchParams.keys())) {
      const lower = key.toLowerCase()
      if (lower.startsWith('utm_') || lower === 'fbclid' || lower === 'gclid') {
        u.searchParams.delete(key)
      }
    }
    u.searchParams.sort()
    const path = u.pathname.replace(/\/+$/, '') || '/'
    const query = u.searchParams.toString()
    return `${u.protocol}//${u.host}${path}${query ? `?${query}` : ''}`
  } catch {
    return rawUrl.trim()
  }
}

/**
 * Computes a deterministic product key from the product link (or image URL fallback).
 */
export async function computeProductKey(link: string | null, imageUrl: string): Promise<string> {
  const basis = link && link.trim()
    ? `url:${normalizeProductUrl(link)}`
    : `img:${normalizeProductUrl(imageUrl)}`
  return sha256Hex(basis)
}

/**
 * Sanitizes and normalizes target account/board selections for multi-account publishing.
 */
export function normalizePublishTargets(raw: unknown): PublishTargetInput[] {
  if (!Array.isArray(raw)) {
    return []
  }

  const seen = new Set<string>()
  const targets: PublishTargetInput[] = []

  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const accountId = typeof (item as PublishTargetInput).accountId === 'string'
      ? (item as PublishTargetInput).accountId.trim()
      : ''
    const boardId = typeof (item as PublishTargetInput).boardId === 'string'
      ? (item as PublishTargetInput).boardId.trim()
      : ''
    const boardName = typeof (item as PublishTargetInput).boardName === 'string'
      ? (item as PublishTargetInput).boardName.trim()
      : undefined

    if (!accountId || !boardId) {
      continue
    }
    const dedupeKey = `${accountId}:${boardId}`
    if (seen.has(dedupeKey)) {
      continue
    }
    seen.add(dedupeKey)
    targets.push({ accountId, boardId, boardName })
  }

  return targets
}

/**
 * Publishes a saved pin draft to selected accounts, blocking any product already published to an account.
 */
export async function publishPinToTargetsWithDb(
  db: D1Database,
  creds: { appId: string; appSecret: string },
  userId: string,
  pin: PinDraftRow,
  targets: PublishTargetInput[],
): Promise<PublishAttemptResult[]> {
  if (targets.length === 0) {
    return []
  }

  const productKey = pin.product_key || await computeProductKey(pin.link, pin.image_url)

  const accountsRes = await db
    .prepare('SELECT id, pinterest_user_id, username FROM pinterest_accounts WHERE user_id = ?')
    .bind(userId)
    .all<{ id: string; pinterest_user_id: string; username: string }>()

  const accountMap = new Map(
    (accountsRes.results ?? []).map(acc => [
      acc.id,
      { username: acc.username, pinterestUserId: acc.pinterest_user_id },
    ]),
  )
  const results: PublishAttemptResult[] = []

  for (const target of targets) {
    const accountInfo = accountMap.get(target.accountId)
    if (!accountInfo) {
      results.push({
        accountId: target.accountId,
        accountUsername: 'unknown',
        boardId: target.boardId,
        boardName: target.boardName ?? null,
        status: 'failed',
        pinterestPinId: null,
        errorMessage: 'Connected Pinterest account not found.',
      })
      continue
    }

    const lockedProduct = await db
      .prepare(
        `SELECT pinterest_pin_id, board_name
         FROM published_products
         WHERE user_id = ? AND product_key = ? AND pinterest_user_id = ?
         LIMIT 1`,
      )
      .bind(userId, productKey, accountInfo.pinterestUserId)
      .first<{ pinterest_pin_id: string | null; board_name: string | null }>()

    if (lockedProduct) {
      results.push({
        accountId: target.accountId,
        accountUsername: accountInfo.username,
        boardId: target.boardId,
        boardName: target.boardName ?? lockedProduct.board_name ?? null,
        status: 'skipped',
        pinterestPinId: lockedProduct.pinterest_pin_id,
        errorMessage: 'Product already published to this Pinterest account (locked against re-publishing).',
      })
      continue
    }

    const existing = await db
      .prepare(
        `SELECT status, pinterest_pin_id
         FROM pin_publications
         WHERE pin_id = ? AND pinterest_account_id = ? AND board_id = ?
         LIMIT 1`,
      )
      .bind(pin.id, target.accountId, target.boardId)
      .first<{ status: string; pinterest_pin_id: string | null }>()

    if (existing?.status === 'published') {
      results.push({
        accountId: target.accountId,
        accountUsername: accountInfo.username,
        boardId: target.boardId,
        boardName: target.boardName ?? null,
        status: 'skipped',
        pinterestPinId: existing.pinterest_pin_id,
        errorMessage: 'Already published to this account and board.',
      })
      continue
    }

    const now = Date.now()
    let status: 'published' | 'failed' = 'failed'
    let pinterestPinId: string | null = null
    let errorMessage: string | null = null
    let permissionError = false
    let linkBlocked = false
    let publishedAt: number | null = null

    try {
      const payload: Record<string, unknown> = {
        board_id: target.boardId,
        title: pin.title,
        media_source: {
          source_type: 'image_url',
          url: pin.image_url,
        },
      }
      if (pin.description) {
        payload.description = pin.description
      }
      if (pin.link) {
        payload.link = pin.link
      }
      if (pin.alt_text) {
        payload.alt_text = pin.alt_text
      }

      const created = await fetchPinterestApiWithAutoRefresh<{ id?: string }>(
        db,
        creds,
        userId,
        target.accountId,
        'https://api.pinterest.com/v5/pins',
        {
          method: 'POST',
          body: payload,
        },
      )

      pinterestPinId = created?.id ?? null
      status = 'published'
      publishedAt = now
    } catch (err: unknown) {
      const fetchErr = err as { data?: { message?: string }; statusMessage?: string; message?: string }
      const rawError = fetchErr?.data?.message || fetchErr?.statusMessage || fetchErr?.message || 'Pinterest API error'
      permissionError = isPinterestPermissionError(rawError)
      linkBlocked = isPinterestBlockedLinkError(rawError)
      if (permissionError) {
        errorMessage = `${rawError} — Reconnect your Pinterest account on Dashboard > Accounts to grant boards:write.`
      } else if (linkBlocked) {
        errorMessage = `${rawError} — Claim/verify your domain in Pinterest Business Settings or appeal the domain block in Pinterest Help Center.`
      } else {
        errorMessage = rawError
      }
    }

    await db
      .prepare(
        `INSERT INTO pin_publications (
          id, pin_id, user_id, pinterest_account_id, account_username,
          board_id, board_name, pinterest_pin_id, status, error_message, published_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(pin_id, pinterest_account_id, board_id) DO UPDATE SET
          account_username = excluded.account_username,
          board_name = COALESCE(excluded.board_name, pin_publications.board_name),
          pinterest_pin_id = COALESCE(excluded.pinterest_pin_id, pin_publications.pinterest_pin_id),
          status = excluded.status,
          error_message = excluded.error_message,
          published_at = COALESCE(excluded.published_at, pin_publications.published_at)`,
      )
      .bind(
        crypto.randomUUID(),
        pin.id,
        userId,
        target.accountId,
        accountInfo.username,
        target.boardId,
        target.boardName ?? null,
        pinterestPinId,
        status,
        errorMessage,
        publishedAt,
        now,
      )
      .run()

    if (status === 'published' && publishedAt !== null) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO published_products (
            id, user_id, product_key, pinterest_user_id, pinterest_account_id,
            account_username, board_id, board_name, pin_id, pinterest_pin_id,
            product_title, product_link, image_url, published_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          crypto.randomUUID(),
          userId,
          productKey,
          accountInfo.pinterestUserId,
          target.accountId,
          accountInfo.username,
          target.boardId,
          target.boardName ?? null,
          pin.id,
          pinterestPinId,
          pin.title,
          pin.link,
          pin.image_url,
          publishedAt,
        )
        .run()
    }

    results.push({
      accountId: target.accountId,
      accountUsername: accountInfo.username,
      boardId: target.boardId,
      boardName: target.boardName ?? null,
      status,
      pinterestPinId,
      errorMessage,
      ...(permissionError ? { permissionError: true } : {}),
      ...(linkBlocked ? { linkBlocked: true } : {}),
    })
  }

  return results
}

/**
 * Publishes a saved pin draft to one or more connected Pinterest accounts and records each result in D1.
 */
export async function publishPinToTargets(
  event: H3Event,
  userId: string,
  pin: PinDraftRow,
  targets: PublishTargetInput[],
): Promise<PublishAttemptResult[]> {
  return publishPinToTargetsWithDb(
    useDB(event),
    getPinterestCredentials(event),
    userId,
    pin,
    targets,
  )
}

/**
 * Lists all saved pins, their per-account publications, and locked product account IDs for a user.
 */
export async function listUserPins(event: H3Event, userId: string) {
  const db = useDB(event)
  const [draftsRes, pubsRes, locksRes] = await db.batch([
    db
      .prepare('SELECT * FROM pin_drafts WHERE user_id = ? ORDER BY created_at DESC')
      .bind(userId),
    db
      .prepare('SELECT * FROM pin_publications WHERE user_id = ? ORDER BY created_at DESC')
      .bind(userId),
    db
      .prepare('SELECT * FROM published_products WHERE user_id = ? ORDER BY published_at DESC')
      .bind(userId),
  ])

  const drafts = (draftsRes?.results ?? []) as PinDraftRow[]
  const pubs = (pubsRes?.results ?? []) as PinPublicationRow[]
  const locks = (locksRes?.results ?? []) as PublishedProductRow[]

  const pubsByPin = new Map<string, Array<{
    id: string
    accountId: string | null
    accountUsername: string
    boardId: string
    boardName: string | null
    pinterestPinId: string | null
    status: 'published' | 'failed'
    errorMessage: string | null
    publishedAt: number | null
    createdAt: number
  }>>()

  for (const pub of pubs) {
    const list = pubsByPin.get(pub.pin_id) ?? []
    list.push({
      id: pub.id,
      accountId: pub.pinterest_account_id,
      accountUsername: pub.account_username,
      boardId: pub.board_id,
      boardName: pub.board_name,
      pinterestPinId: pub.pinterest_pin_id,
      status: pub.status,
      errorMessage: pub.error_message,
      publishedAt: pub.published_at,
      createdAt: pub.created_at,
    })
    pubsByPin.set(pub.pin_id, list)
  }

  const lockedAccountsByProductKey = new Map<string, Array<{
    pinterestUserId: string
    accountId: string | null
    accountUsername: string
    boardName: string | null
    pinterestPinId: string | null
    publishedAt: number
  }>>()

  for (const lock of locks) {
    const list = lockedAccountsByProductKey.get(lock.product_key) ?? []
    list.push({
      pinterestUserId: lock.pinterest_user_id,
      accountId: lock.pinterest_account_id,
      accountUsername: lock.account_username,
      boardName: lock.board_name,
      pinterestPinId: lock.pinterest_pin_id,
      publishedAt: lock.published_at,
    })
    lockedAccountsByProductKey.set(lock.product_key, list)
  }

  return drafts.map(pin => ({
    id: pin.id,
    title: pin.title,
    description: pin.description,
    link: pin.link,
    imageUrl: pin.image_url,
    altText: pin.alt_text,
    productKey: pin.product_key,
    createdAt: pin.created_at,
    updatedAt: pin.updated_at,
    publications: pubsByPin.get(pin.id) ?? [],
    lockedAccounts: pin.product_key ? (lockedAccountsByProductKey.get(pin.product_key) ?? []) : [],
  }))
}

/**
 * Validates, stores a pin draft in D1 (reusing existing product draft if same product_key), and publishes to targets.
 */
export async function createAndPublishPin(
  event: H3Event,
  userId: string,
  body: CreatePinInput,
) {
  const title = (body?.title || '').trim()
  const description = (body?.description || '').trim() || null
  const link = (body?.link || '').trim() || null
  const imageUrl = (body?.imageUrl || '').trim()
  const altText = (body?.altText || '').trim() || null
  const targets = normalizePublishTargets(body?.targets)

  if (!title || title.length > 100) {
    throw createError({ statusCode: 400, statusMessage: 'Title is required (max 100 characters).' })
  }
  if (!imageUrl || !isHttpUrl(imageUrl)) {
    throw createError({ statusCode: 400, statusMessage: 'A valid public http(s) imageUrl is required.' })
  }
  if (link && (!isHttpUrl(link) || link.length > 2048)) {
    throw createError({ statusCode: 400, statusMessage: 'Destination link must be a valid http(s) URL.' })
  }
  if (description && description.length > 800) {
    throw createError({ statusCode: 400, statusMessage: 'Description max length is 800 characters.' })
  }
  if (altText && altText.length > 500) {
    throw createError({ statusCode: 400, statusMessage: 'Alt text max length is 500 characters.' })
  }

  const db = useDB(event)
  const productKey = await computeProductKey(link, imageUrl)
  const existingDraft = await db
    .prepare('SELECT * FROM pin_drafts WHERE user_id = ? AND product_key = ? LIMIT 1')
    .bind(userId, productKey)
    .first<PinDraftRow>()

  let pin: PinDraftRow
  if (existingDraft) {
    pin = existingDraft
  } else {
    const now = Date.now()
    pin = {
      id: crypto.randomUUID(),
      user_id: userId,
      title,
      description,
      link,
      image_url: imageUrl,
      alt_text: altText,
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
  }

  const results = await publishPinToTargets(event, userId, pin, targets)
  return {
    ok: true,
    pinId: pin.id,
    productKey,
    reusedExistingDraft: Boolean(existingDraft),
    results,
  }
}

/**
 * Publishes an existing saved pin draft to additional Pinterest account/board targets.
 */
export async function publishExistingPin(
  event: H3Event,
  userId: string,
  pinId: string,
  rawTargets: unknown,
) {
  const targets = normalizePublishTargets(rawTargets)
  if (targets.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Select at least one Pinterest account and board.' })
  }

  const db = useDB(event)
  const pin = await db
    .prepare('SELECT * FROM pin_drafts WHERE id = ? AND user_id = ? LIMIT 1')
    .bind(pinId, userId)
    .first<PinDraftRow>()

  if (!pin) {
    throw createError({ statusCode: 404, statusMessage: 'Pin draft not found.' })
  }

  const results = await publishPinToTargets(event, userId, pin, targets)
  return {
    ok: true,
    pinId: pin.id,
    results,
  }
}

/**
 * Retries failed pin publications (up to a bounded batch) and updates feed_seen_items on success.
 */
export async function retryFailedPinsWithDb(
  db: D1Database,
  creds: { appId: string; appSecret: string },
  userId: string,
  options: { pinId?: string; limit?: number; stripLink?: boolean } = {},
) {
  const maxBatch = Math.min(Math.max(Math.round(options.limit ?? 10), 1), 15)
  const pinFilter = options.pinId?.trim() || null

  const failedRows = pinFilter
    ? await db
        .prepare(
          `SELECT pp.pin_id, pp.pinterest_account_id, pp.board_id, pp.board_name
           FROM pin_publications pp
           WHERE pp.user_id = ? AND pp.pin_id = ? AND pp.status = 'failed'
             AND pp.pinterest_account_id IS NOT NULL
           ORDER BY pp.created_at DESC
           LIMIT ?`,
        )
        .bind(userId, pinFilter, maxBatch)
        .all<{
          pin_id: string
          pinterest_account_id: string
          board_id: string
          board_name: string | null
        }>()
    : await db
        .prepare(
          `SELECT pp.pin_id, pp.pinterest_account_id, pp.board_id, pp.board_name
           FROM pin_publications pp
           WHERE pp.user_id = ? AND pp.status = 'failed'
             AND pp.pinterest_account_id IS NOT NULL
           ORDER BY pp.created_at DESC
           LIMIT ?`,
        )
        .bind(userId, maxBatch)
        .all<{
          pin_id: string
          pinterest_account_id: string
          board_id: string
          board_name: string | null
        }>()

  const targetsByPin = new Map<string, PublishTargetInput[]>()
  for (const row of failedRows.results ?? []) {
    const list = targetsByPin.get(row.pin_id) ?? []
    if (!list.some(t => t.accountId === row.pinterest_account_id && t.boardId === row.board_id)) {
      list.push({
        accountId: row.pinterest_account_id,
        boardId: row.board_id,
        boardName: row.board_name ?? undefined,
      })
    }
    targetsByPin.set(row.pin_id, list)
  }

  let publishedCount = 0
  let failedCount = 0
  let permissionWarning: string | null = null
  let linkBlockedWarning: string | null = null
  const items: Array<{ pinId: string; title: string; results: PublishAttemptResult[] }> = []

  for (const [pinId, targets] of targetsByPin.entries()) {
    let pin = await db
      .prepare('SELECT * FROM pin_drafts WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(pinId, userId)
      .first<PinDraftRow>()

    if (!pin) {
      continue
    }

    if (options.stripLink && pin.link) {
      pin = { ...pin, link: null, updated_at: Date.now() }
      await db
        .prepare('UPDATE pin_drafts SET link = NULL, updated_at = ? WHERE id = ? AND user_id = ?')
        .bind(pin.updated_at, pin.id, userId)
        .run()
    }

    const results = await publishPinToTargetsWithDb(db, creds, userId, pin, targets)
    items.push({ pinId, title: pin.title, results })

    const okHere = results.filter(r => r.status === 'published').length
    const failHere = results.filter(r => r.status === 'failed').length
    publishedCount += okHere
    failedCount += failHere

    if (okHere > 0) {
      await db
        .prepare(
          `UPDATE feed_seen_items
           SET status = 'published'
           WHERE pin_id = ? AND user_id = ? AND status = 'failed'`,
        )
        .bind(pin.id, userId)
        .run()
    }

    const permFail = results.find(r => r.permissionError || isPinterestPermissionError(r.errorMessage))
    if (permFail) {
      permissionWarning = permFail.errorMessage || 'Missing Pinterest boards:write scope. Please reconnect Pinterest.'
      break
    }

    const linkFail = results.find(r => r.linkBlocked || isPinterestBlockedLinkError(r.errorMessage))
    if (linkFail) {
      linkBlockedWarning = linkFail.errorMessage || 'Pinterest blocked this link as potential spam.'
      break
    }

    if (results.some(r => r.errorMessage?.toLowerCase().includes('rate') || r.errorMessage?.includes('429'))) {
      break
    }
  }

  return {
    ok: failedCount === 0 && !permissionWarning && !linkBlockedWarning,
    retriedPins: items.length,
    publishedCount,
    failedCount,
    permissionWarning,
    linkBlockedWarning,
    items,
  }
}
