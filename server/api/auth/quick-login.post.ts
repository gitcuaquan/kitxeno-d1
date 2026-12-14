interface QuickLoginBody {
  token?: string
}

interface QuickLinkVerifyRow {
  id: string
  user_id: string
}

export default defineEventHandler(async (event) => {
  const body = await readBody<QuickLoginBody>(event)
  const rawToken = (body?.token || '').trim()
  if (!rawToken || !rawToken.startsWith('kxl_')) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid quick login link.' })
  }

  const tokenHash = await sha256Hex(rawToken)
  const db = useDB(event)
  const link = await db
    .prepare('SELECT id, user_id FROM quick_login_links WHERE token_hash = ? LIMIT 1')
    .bind(tokenHash)
    .first<QuickLinkVerifyRow>()

  if (!link) {
    throw createError({ statusCode: 401, statusMessage: 'Quick login link is invalid or expired.' })
  }

  const now = Date.now()
  const updateRes = await db
    .prepare(
      `UPDATE quick_login_links
       SET used_count = used_count + 1,
           last_used_at = ?
       WHERE id = ?
         AND revoked_at IS NULL
         AND expires_at > ?
         AND (single_use = 0 OR used_count = 0)`,
    )
    .bind(now, link.id, now)
    .run()

  if (!updateRes.meta?.changes) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Quick login link has already been used, revoked, or expired.',
    })
  }

  await createSession(event, link.user_id)
  return { ok: true }
})
