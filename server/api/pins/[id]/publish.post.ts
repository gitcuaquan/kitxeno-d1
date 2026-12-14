interface PublishPinBody {
  targets?: unknown
}

export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const pinId = getRouterParam(event, 'id')
  if (!pinId) {
    throw createError({ statusCode: 400, statusMessage: 'Pin ID is required.' })
  }

  const body = await readBody<PublishPinBody>(event)
  const targets = normalizePublishTargets(body?.targets)
  if (targets.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Select at least one Pinterest account and board.' })
  }

  const db = useDB(event)
  const pin = await db
    .prepare('SELECT * FROM pin_drafts WHERE id = ? AND user_id = ? LIMIT 1')
    .bind(pinId, session.user.id)
    .first<PinDraftRow>()

  if (!pin) {
    throw createError({ statusCode: 404, statusMessage: 'Pin draft not found.' })
  }

  const results = await publishPinToTargets(event, session.user.id, pin, targets)
  return {
    ok: true,
    pinId: pin.id,
    results,
  }
})
