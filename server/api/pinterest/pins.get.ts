export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required.' })
  }

  const query = getQuery(event)
  const accountId = typeof query.account_id === 'string' ? query.account_id.trim() : undefined
  const boardId = typeof query.board_id === 'string' ? query.board_id.trim() : ''
  const pageSize = typeof query.page_size === 'string' ? query.page_size : '12'
  const bookmark = typeof query.bookmark === 'string' ? query.bookmark : ''

  const accessToken = await getValidPinterestAccessToken(event, session.user.id, accountId)

  const basePath = boardId
    ? `https://api.pinterest.com/v5/boards/${encodeURIComponent(boardId)}/pins`
    : 'https://api.pinterest.com/v5/pins'

  const url = new URL(basePath)
  url.searchParams.set('page_size', pageSize)
  if (bookmark) {
    url.searchParams.set('bookmark', bookmark)
  }

  return await $fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })
})
