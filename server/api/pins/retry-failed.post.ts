interface RetryFailedBody {
  pinId?: string
  limit?: number
  stripLink?: boolean
}

export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'pins:write')
  const body = await readBody<RetryFailedBody>(event).catch(() => ({} as RetryFailedBody))

  return await retryFailedPinsWithDb(useDB(event), getPinterestCredentials(event), userId, {
    pinId: typeof body?.pinId === 'string' ? body.pinId : undefined,
    limit: typeof body?.limit === 'number' ? body.limit : 10,
    stripLink: body?.stripLink === true,
  })
})
