export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    clearAuthCookies(event)
    throw createError({
      statusCode: 401,
      statusMessage: 'Not authenticated.',
    })
  }

  const db = useDB(event)
  await db.batch([
    db.prepare('DELETE FROM catalog_batches WHERE user_id = ?').bind(session.user.id),
    db.prepare('DELETE FROM published_products WHERE user_id = ?').bind(session.user.id),
    db.prepare('DELETE FROM feed_seen_items WHERE user_id = ?').bind(session.user.id),
    db.prepare('DELETE FROM feed_sources WHERE user_id = ?').bind(session.user.id),
    db.prepare('DELETE FROM quick_login_links WHERE user_id = ?').bind(session.user.id),
    db.prepare('DELETE FROM api_keys WHERE user_id = ?').bind(session.user.id),
    db.prepare('DELETE FROM pin_publications WHERE user_id = ?').bind(session.user.id),
    db.prepare('DELETE FROM pin_drafts WHERE user_id = ?').bind(session.user.id),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(session.user.id),
    db.prepare('DELETE FROM pinterest_accounts WHERE user_id = ?').bind(session.user.id),
    db.prepare('DELETE FROM users WHERE id = ?').bind(session.user.id),
  ])

  clearAuthCookies(event)
  return { ok: true, deleted: true }
})
