export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const pinId = getRouterParam(event, 'id')
  if (!pinId) {
    throw createError({ statusCode: 400, statusMessage: 'Pin ID is required.' })
  }

  const db = useDB(event)
  await db.batch([
    db.prepare('DELETE FROM pin_publications WHERE pin_id = ? AND user_id = ?').bind(pinId, session.user.id),
    db.prepare('DELETE FROM pin_drafts WHERE id = ? AND user_id = ?').bind(pinId, session.user.id),
  ])

  return { ok: true }
})
