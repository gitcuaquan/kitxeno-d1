interface RegisterBody {
  email?: string
  password?: string
  name?: string
}

export default defineEventHandler(async (event) => {
  const body = await readBody<RegisterBody>(event)
  const email = (body?.email || '').trim().toLowerCase()
  const password = body?.password || ''
  const name = (body?.name || '').trim() || null

  if (!email || !email.includes('@')) {
    throw createError({ statusCode: 400, statusMessage: 'Valid email is required.' })
  }
  if (password.length < 8) {
    throw createError({ statusCode: 400, statusMessage: 'Password must be at least 8 characters.' })
  }

  const db = useDB(event)
  const existing = await db
    .prepare('SELECT id FROM users WHERE email = ? LIMIT 1')
    .bind(email)
    .first<{ id: string }>()

  if (existing) {
    throw createError({ statusCode: 409, statusMessage: 'An account with this email already exists.' })
  }

  const userId = crypto.randomUUID()
  const passwordHash = await hashPassword(password)
  const now = Date.now()

  await db
    .prepare(
      'INSERT INTO users (id, email, name, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(userId, email, name, passwordHash, now, now)
    .run()

  await createSession(event, userId)
  return { ok: true, user: { id: userId, email, name } }
})
