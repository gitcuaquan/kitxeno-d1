export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const db = useDB(event)
  const [draftsRes, pubsRes] = await db.batch([
    db
      .prepare('SELECT * FROM pin_drafts WHERE user_id = ? ORDER BY created_at DESC')
      .bind(session.user.id),
    db
      .prepare('SELECT * FROM pin_publications WHERE user_id = ? ORDER BY created_at DESC')
      .bind(session.user.id),
  ])

  const drafts = (draftsRes?.results ?? []) as PinDraftRow[]
  const pubs = (pubsRes?.results ?? []) as PinPublicationRow[]

  const pubsByPin = new Map<string, Array<{
    id: string
    accountId: string | null
    accountUsername: string
    boardId: string
    boardName: string | null
    pinterestPinId: string | null
    status: 'published' | 'failed'
    errorMessage: string | null
    publishedAt: number | null
    createdAt: number
  }>>()

  for (const pub of pubs) {
    const list = pubsByPin.get(pub.pin_id) ?? []
    list.push({
      id: pub.id,
      accountId: pub.pinterest_account_id,
      accountUsername: pub.account_username,
      boardId: pub.board_id,
      boardName: pub.board_name,
      pinterestPinId: pub.pinterest_pin_id,
      status: pub.status,
      errorMessage: pub.error_message,
      publishedAt: pub.published_at,
      createdAt: pub.created_at,
    })
    pubsByPin.set(pub.pin_id, list)
  }

  return {
    pins: drafts.map(pin => ({
      id: pin.id,
      title: pin.title,
      description: pin.description,
      link: pin.link,
      imageUrl: pin.image_url,
      altText: pin.alt_text,
      createdAt: pin.created_at,
      updatedAt: pin.updated_at,
      publications: pubsByPin.get(pin.id) ?? [],
    })),
  }
})
