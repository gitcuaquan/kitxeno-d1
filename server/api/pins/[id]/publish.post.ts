export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'pins:write')
  const pinId = getRouterParam(event, 'id')
  if (!pinId) {
    throw createError({ statusCode: 400, statusMessage: 'Pin ID is required.' })
  }

  const body = await readBody<{ targets?: unknown }>(event)
  return await publishExistingPin(event, userId, pinId, body?.targets)
})
