interface PreviewFeedBody {
  feedUrl?: string
}

export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'pins:read')
  const body = await readBody<PreviewFeedBody>(event)
  return await previewFeedForUser(useDB(event), userId, body?.feedUrl || '')
})
