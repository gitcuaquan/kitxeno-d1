export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'pins:write')
  const body = await readBody<CatalogBatchInput>(event)
  if (!body?.accountId) {
    throw createError({ statusCode: 400, statusMessage: 'accountId is required.' })
  }

  return await pushCatalogBatchWithDb(
    useDB(event),
    getPinterestCredentials(event),
    userId,
    body,
  )
})
