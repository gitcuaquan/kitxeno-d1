export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'accounts:read')
  const query = getQuery(event)
  const accountId = typeof query.account_id === 'string' ? query.account_id.trim() : undefined
  const pageSize = typeof query.page_size === 'string' ? query.page_size : '12'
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
