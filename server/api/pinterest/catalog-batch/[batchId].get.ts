export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'pins:read')
  const batchId = getRouterParam(event, 'batchId')
  if (!batchId) {
    throw createError({ statusCode: 400, statusMessage: 'batchId is required.' })
  }

  const query = getQuery(event)
  const accountId = typeof query.account_id === 'string' ? query.account_id.trim() : undefined

  return await checkCatalogBatchStatusWithDb(
    useDB(event),
    getPinterestCredentials(event),
    userId,
    batchId,
    accountId,
  )
})
