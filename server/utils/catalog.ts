import type { D1Database } from '@cloudflare/workers-types'

export interface CatalogItemPayload {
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
}

export interface CatalogBatchInput {
  accountId: string
  catalogId?: string
  catalogType?: 'RETAIL' | 'HOTEL' | 'CREATIVE_ASSETS'
  country?: string
  language?: string
  operation?: 'UPSERT' | 'UPDATE' | 'DELETE'
  items: CatalogItemPayload[]
}

/**
 * Lists Pinterest Catalogs accessible to the specified connected Pinterest account.
 */
export async function listAccountCatalogsWithDb(
  db: D1Database,
  creds: { appId: string; appSecret: string },
  userId: string,
  accountId: string,
) {
  return await fetchPinterestApiWithAutoRefresh<{
    items?: Array<{ id: string; name?: string; catalog_type?: string }>
  }>(db, creds, userId, accountId, 'https://api.pinterest.com/v5/catalogs')
}

/**
 * Pushes a batch of product items to Pinterest Catalogs v5 (POST /v5/catalogs/items/batch) and records it in D1.
 */
export async function pushCatalogBatchWithDb(
  db: D1Database,
  creds: { appId: string; appSecret: string },
  userId: string,
  input: CatalogBatchInput,
) {
  if (!input.items || input.items.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'At least one catalog item is required.' })
  }

  const account = await db
    .prepare('SELECT id, username FROM pinterest_accounts WHERE id = ? AND user_id = ? LIMIT 1')
    .bind(input.accountId, userId)
    .first<{ id: string; username: string }>()

  if (!account) {
    throw createError({ statusCode: 404, statusMessage: 'Connected Pinterest account not found.' })
  }

  const country = (input.country || 'US').trim().toUpperCase().slice(0, 2) || 'US'
  const language = (input.language || 'EN').trim().toUpperCase().slice(0, 5) || 'EN'
  const catalogType = input.catalogType || 'RETAIL'
  const operation = input.operation || 'UPSERT'
  const catalogId = (input.catalogId || '').trim() || null
  const slicedItems = input.items.slice(0, 25)

  const bodyPayload: Record<string, unknown> = {
    catalog_type: catalogType,
    country,
    language,
    items: slicedItems.map(item => ({
      item_id: item.item_id,
      operation,
      attributes: item.attributes,
    })),
  }
  if (catalogId) {
    bodyPayload.catalog_id = catalogId
  }

  const now = Date.now()
  const rowId = crypto.randomUUID()
  let batchId: string | null = null
  let status = 'failed'
  let errorMessage: string | null = null
  let responseJson: string | null = null

  try {
    const res = await fetchPinterestApiWithAutoRefresh<{ batch_id?: string; status?: string }>(
      db,
      creds,
      userId,
      account.id,
      'https://api.pinterest.com/v5/catalogs/items/batch',
      {
        method: 'POST',
        body: bodyPayload,
      },
    )
    batchId = res?.batch_id ?? null
    status = res?.status || 'PROCESSING'
    responseJson = JSON.stringify(res)
  } catch (err: unknown) {
    const fetchErr = err as { data?: { message?: string }; statusMessage?: string; message?: string }
    errorMessage = fetchErr?.data?.message || fetchErr?.statusMessage || fetchErr?.message || 'Catalog batch failed.'
    if (fetchErr?.data) {
      responseJson = JSON.stringify(fetchErr.data)
    }
  }

  await db
    .prepare(
      `INSERT INTO catalog_batches (
        id, user_id, pinterest_account_id, account_username, catalog_id,
        country, language, operation, batch_id, item_count, status,
        response_json, error_message, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      rowId,
      userId,
      account.id,
      account.username,
      catalogId,
      country,
      language,
      operation,
      batchId,
      slicedItems.length,
      status,
      responseJson,
      errorMessage,
      now,
      now,
    )
    .run()

  return {
    ok: !errorMessage,
    id: rowId,
    accountId: account.id,
    accountUsername: account.username,
    batchId,
    status,
    itemCount: slicedItems.length,
    errorMessage,
  }
}

/**
 * Checks batch processing progress via GET /v5/catalogs/items/batch/{batch_id} and updates D1.
 */
export async function checkCatalogBatchStatusWithDb(
  db: D1Database,
  creds: { appId: string; appSecret: string },
  userId: string,
  batchId: string,
  accountId?: string,
) {
  const existing = await db
    .prepare(
      'SELECT id, pinterest_account_id FROM catalog_batches WHERE user_id = ? AND batch_id = ? LIMIT 1',
    )
    .bind(userId, batchId)
    .first<{ id: string; pinterest_account_id: string | null }>()

  const resolvedAccountId = accountId || existing?.pinterest_account_id || undefined
  const res = await fetchPinterestApiWithAutoRefresh<{ batch_id?: string; status?: string }>(
    db,
    creds,
    userId,
    resolvedAccountId,
    `https://api.pinterest.com/v5/catalogs/items/batch/${encodeURIComponent(batchId)}`,
  )

  if (existing) {
    await db
      .prepare(
        `UPDATE catalog_batches
         SET status = ?, response_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .bind(res?.status || 'UNKNOWN', JSON.stringify(res), Date.now(), existing.id, userId)
      .run()
  }

  return res
}
