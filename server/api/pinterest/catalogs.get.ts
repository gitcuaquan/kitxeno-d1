export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'accounts:read')
  const query = getQuery(event)
  const accountId = typeof query.account_id === 'string' ? query.account_id.trim() : ''
  if (!accountId) {
    throw createError({ statusCode: 400, statusMessage: 'account_id is required.' })
  }

  return await listAccountCatalogsWithDb(
    useDB(event),
    getPinterestCredentials(event),
    userId,
    accountId,
  )
})
