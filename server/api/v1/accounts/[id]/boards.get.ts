export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'accounts:read')
  const accountId = getRouterParam(event, 'id')
  if (!accountId) {
    throw createError({ statusCode: 400, statusMessage: 'Account ID is required.' })
  }

  const query = getQuery(event)
  const pageSize = typeof query.page_size === 'string' ? query.page_size : '25'
  const bookmark = typeof query.bookmark === 'string' ? query.bookmark : ''

  const url = new URL('https://api.pinterest.com/v5/boards')
  url.searchParams.set('page_size', pageSize)
  if (bookmark) {
    url.searchParams.set('bookmark', bookmark)
  }

  return await fetchPinterestApiWithAutoRefresh(
    useDB(event),
    getPinterestCredentials(event),
    userId,
    accountId,
    url.toString(),
  )
})
