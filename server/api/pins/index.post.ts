export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'pins:write')
  const body = await readBody<CreatePinInput>(event)
  return await createAndPublishPin(event, userId, body)
})
