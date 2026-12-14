interface CreatePinBody {
  title?: string
  description?: string
  link?: string
  imageUrl?: string
  altText?: string
  targets?: unknown
}

export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const body = await readBody<CreatePinBody>(event)
  const title = (body?.title || '').trim()
  const description = (body?.description || '').trim() || null
  const link = (body?.link || '').trim() || null
  const imageUrl = (body?.imageUrl || '').trim()
  const altText = (body?.altText || '').trim() || null
  const targets = normalizePublishTargets(body?.targets)

  if (!title || title.length > 100) {
    throw createError({ statusCode: 400, statusMessage: 'Title is required (max 100 characters).' })
  }
  if (!imageUrl || !isHttpUrl(imageUrl)) {
    throw createError({ statusCode: 400, statusMessage: 'A valid public http(s) imageUrl is required.' })
  }
  if (link && (!isHttpUrl(link) || link.length > 2048)) {
    throw createError({ statusCode: 400, statusMessage: 'Destination link must be a valid http(s) URL.' })
  }
  if (description && description.length > 800) {
    throw createError({ statusCode: 400, statusMessage: 'Description max length is 800 characters.' })
  }
  if (altText && altText.length > 500) {
    throw createError({ statusCode: 400, statusMessage: 'Alt text max length is 500 characters.' })
  }

  const db = useDB(event)
  const now = Date.now()
  const pin: PinDraftRow = {
    id: crypto.randomUUID(),
    user_id: session.user.id,
    title,
    description,
    link,
    image_url: imageUrl,
    alt_text: altText,
    created_at: now,
    updated_at: now,
  }

  await db
    .prepare(
      `INSERT INTO pin_drafts (id, user_id, title, description, link, image_url, alt_text, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      pin.id,
      pin.user_id,
      pin.title,
      pin.description,
      pin.link,
      pin.image_url,
      pin.alt_text,
      pin.created_at,
      pin.updated_at,
    )
    .run()

  const results = await publishPinToTargets(event, session.user.id, pin, targets)
  return {
    ok: true,
    pinId: pin.id,
    results,
  }
})
