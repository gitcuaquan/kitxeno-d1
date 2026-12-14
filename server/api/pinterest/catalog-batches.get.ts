interface BatchRow {
  id: string
  pinterest_account_id: string | null
  account_username: string
  catalog_id: string | null
  country: string
  language: string
  operation: string
  batch_id: string | null
  item_count: number
  status: string
  error_message: string | null
  created_at: number
  updated_at: number
}

export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'pins:read')
  const db = useDB(event)
  const res = await db
    .prepare(
      `SELECT id, pinterest_account_id, account_username, catalog_id, country, language,
              operation, batch_id, item_count, status, error_message, created_at, updated_at
       FROM catalog_batches
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 30`,
    )
    .bind(userId)
    .all<BatchRow>()

  return {
    batches: (res.results ?? []).map(b => ({
      id: b.id,
      accountId: b.pinterest_account_id,
      accountUsername: b.account_username,
      catalogId: b.catalog_id,
      country: b.country,
      language: b.language,
      operation: b.operation,
      batchId: b.batch_id,
      itemCount: b.item_count,
      status: b.status,
      errorMessage: b.error_message,
      createdAt: b.created_at,
      updatedAt: b.updated_at,
    })),
  }
})
