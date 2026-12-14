interface ApiKeySummaryRow {
  id: string
  name: string
  key_prefix: string
  scopes: string
  last_used_at: number | null
  expires_at: number | null
  created_at: number
}

export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const db = useDB(event)
  const res = await db
    .prepare(
      `SELECT id, name, key_prefix, scopes, last_used_at, expires_at, created_at
       FROM api_keys
       WHERE user_id = ? AND revoked_at IS NULL
       ORDER BY created_at DESC`,
    )
    .bind(session.user.id)
    .all<ApiKeySummaryRow>()

  return {
    keys: (res.results ?? []).map(k => ({
      id: k.id,
      name: k.name,
      keyPrefix: k.key_prefix,
      scopes: k.scopes.split(',').filter(Boolean),
      lastUsedAt: k.last_used_at,
      expiresAt: k.expires_at,
      createdAt: k.created_at,
    })),
  }
})
