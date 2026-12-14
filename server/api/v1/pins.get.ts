export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'pins:read')
  const pins = await listUserPins(event, userId)
  return { pins }
})
