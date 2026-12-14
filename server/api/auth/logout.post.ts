export default defineEventHandler(async (event) => {
  const sessionId = getCookie(event, SESSION_COOKIE_NAME)
  if (sessionId) {
    const db = useDB(event)
    await db.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run()
  }
  clearAuthCookies(event)
  return { ok: true }
})
