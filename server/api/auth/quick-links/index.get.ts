interface QuickLinkRow {
  id: string
  label: string
  token_prefix: string
  single_use: number
  used_count: number
  last_used_at: number | null
  expires_at: number
  created_at: number
}

export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const db = useDB(event)
  const now = Date.now()
  const res = await db
    .prepare(
      `SELECT id, label, token_prefix, single_use, used_count, last_used_at, expires_at, created_at
       FROM quick_login_links
       WHERE user_id = ?
         AND revoked_at IS NULL
         AND expires_at > ?
         AND (single_use = 0 OR used_count = 0)
       ORDER BY created_at DESC`,
    )
    .bind(session.user.id, now)
    .all<QuickLinkRow>()

  return {
    links: (res.results ?? []).map(item => ({
      id: item.id,
      label: item.label,
      tokenPrefix: item.token_prefix,
      singleUse: item.single_use === 1,
      usedCount: item.used_count,
      lastUsedAt: item.last_used_at,
      expiresAt: item.expires_at,
      createdAt: item.created_at,
    })),
  }
})
