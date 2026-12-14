interface LoginBody {
  email?: string
  password?: string
}

interface UserAuthRow {
  id: string
  email: string | null
  name: string | null
  password_hash: string | null
}

export default defineEventHandler(async (event) => {
  const body = await readBody<LoginBody>(event)
  const email = (body?.email || '').trim().toLowerCase()
  const password = body?.password || ''

  if (!email || !password) {
    throw createError({ statusCode: 400, statusMessage: 'Email and password are required.' })
  }

  const db = useDB(event)
  const user = await db
    .prepare('SELECT id, email, name, password_hash FROM users WHERE email = ? LIMIT 1')
    .bind(email)
    .first<UserAuthRow>()

  if (!user || !user.password_hash) {
    throw createError({ statusCode: 401, statusMessage: 'Invalid email or password.' })
  }

  const valid = await verifyPassword(password, user.password_hash)
  if (!valid) {
    throw createError({ statusCode: 401, statusMessage: 'Invalid email or password.' })
  }

  await createSession(event, user.id)
  return { ok: true, user: { id: user.id, email: user.email, name: user.name } }
})
