interface PublishFeedBody {
  feedUrl?: string
  targets?: unknown
  productKeys?: unknown
  maxItems?: number
  includeLink?: boolean
}

export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'pins:write')
  const body = await readBody<PublishFeedBody>(event)
  const productKeys = Array.isArray(body?.productKeys)
    ? body.productKeys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
    : undefined

  return await publishFromFeedUrl(useDB(event), getPinterestCredentials(event), userId, {
    feedUrl: body?.feedUrl || '',
    targets: normalizePublishTargets(body?.targets),
    productKeys,
    maxItems: body?.maxItems,
    includeLink: body?.includeLink === true,
  })
})
