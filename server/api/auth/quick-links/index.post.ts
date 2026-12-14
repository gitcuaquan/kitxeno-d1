interface CreateQuickLinkBody {
  label?: string
  expiresInMinutes?: number
  singleUse?: boolean
}

const MAX_MINUTES = 60 * 24 * 7

export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const body = await readBody<CreateQuickLinkBody>(event)
  const label = (body?.label || '').trim() || 'Quick Login'
  if (label.length > 80) {
    throw createError({ statusCode: 400, statusMessage: 'Label max length is 80 characters.' })
  }

  const rawMinutes = typeof body?.expiresInMinutes === 'number' ? body.expiresInMinutes : 60
  const expiresInMinutes = Math.min(Math.max(Math.round(rawMinutes), 5), MAX_MINUTES)
  const singleUse = body?.singleUse !== false

  const rawToken = `kxl_${randomHex(24)}`
  const tokenPrefix = rawToken.slice(0, 12)
  const tokenHash = await sha256Hex(rawToken)
  const now = Date.now()
  const expiresAt = now + expiresInMinutes * 60 * 1000
  const id = crypto.randomUUID()

  const db = useDB(event)
  await db
    .prepare(
      `INSERT INTO quick_login_links (
        id, user_id, label, token_prefix, token_hash, single_use, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, session.user.id, label, tokenPrefix, tokenHash, singleUse ? 1 : 0, expiresAt, now)
    .run()

  const origin = getRequestOrigin(event)
  const url = `${origin}/quick-login?token=${encodeURIComponent(rawToken)}`

  return {
    ok: true,
    link: {
      id,
      label,
      tokenPrefix,
      singleUse,
      usedCount: 0,
      expiresAt,
      createdAt: now,
      url,
    },
  }
})
