interface PreviewFeedBody {
  feedUrl?: string
  mode?: 'pins' | 'catalog'
}

export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'pins:read')
  const body = await readBody<PreviewFeedBody>(event)
  const mode = body?.mode === 'catalog' ? 'catalog' : 'pins'
  return await previewFeedForUser(useDB(event), userId, body?.feedUrl || '', mode)
})
