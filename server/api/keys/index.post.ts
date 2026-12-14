interface CreateKeyBody {
  name?: string
  scopes?: unknown
  expiresInDays?: number | null
}

export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const body = await readBody<CreateKeyBody>(event)
  const name = (body?.name || '').trim()
  if (!name || name.length > 80) {
    throw createError({ statusCode: 400, statusMessage: 'Key name is required (max 80 characters).' })
  }

  const scopes = normalizeApiScopes(body?.scopes)
  const expiresInDays = typeof body?.expiresInDays === 'number' && body.expiresInDays > 0
    ? Math.min(body.expiresInDays, 3650)
    : null

  const now = Date.now()
  const expiresAt = expiresInDays ? now + expiresInDays * 24 * 60 * 60 * 1000 : null
  const id = crypto.randomUUID()
  const { rawKey, keyPrefix, keyHash } = await generateApiKey()

  const db = useDB(event)
  await db
    .prepare(
      `INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scopes, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, session.user.id, name, keyPrefix, keyHash, scopes.join(','), expiresAt, now)
    .run()

  return {
    ok: true,
    key: {
      id,
      name,
      keyPrefix,
      scopes,
      expiresAt,
      createdAt: now,
      rawKey,
    },
  }
})
