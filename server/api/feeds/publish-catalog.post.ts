interface FeedCatalogTarget {
  accountId: string
  catalogId?: string
  boardId?: string
  boardName?: string
}

interface PublishFeedCatalogBody {
  feedUrl?: string
  targets?: FeedCatalogTarget[]
  productKeys?: unknown
  country?: string
  language?: string
  defaultPrice?: string
  publishToCatalog?: boolean
  publishAsPin?: boolean
  includePinLink?: boolean
  maxItems?: number
}

export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'pins:write')
  const body = await readBody<PublishFeedCatalogBody>(event)

  const feedUrl = (body?.feedUrl || '').trim()
  const rawTargets = Array.isArray(body?.targets) ? body.targets : []
  if (rawTargets.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Select at least one Pinterest account.' })
  }

  const publishToCatalog = body?.publishToCatalog !== false
  const publishAsPin = body?.publishAsPin === true
  const maxItems = Math.min(Math.max(Math.round(body?.maxItems ?? 5), 1), 10)
  const defaultPrice = (body?.defaultPrice || '29.99 USD').trim()
  const country = (body?.country || 'US').trim().toUpperCase().slice(0, 2) || 'US'
  const language = (body?.language || 'EN').trim().toUpperCase().slice(0, 5) || 'EN'
  const wantedKeys = Array.isArray(body?.productKeys)
    ? new Set(body.productKeys.filter((k): k is string => typeof k === 'string' && k.length > 0))
    : null

  const db = useDB(event)
  const creds = getPinterestCredentials(event)
  const fetched = await fetchAndParseFeed(feedUrl)
  if (fetched.kind !== 'ok') {
    throw createError({
      statusCode: fetched.kind === 'rate_limited' ? 429 : 400,
      statusMessage: fetched.kind === 'not_modified' ? 'Feed not modified.' : fetched.message,
    })
  }

  const selectedItems: Array<{
    itemId: string
    itemGroupId: string | null
    title: string
    description: string
    link: string
    imageUrl: string
    price: string
    availability: 'in stock' | 'out of stock' | 'preorder'
    brand: string | null
    color: string | null
    size: string | null
    productKey: string
  }> = []

  for (const item of fetched.parsed.items) {
    if (selectedItems.length >= maxItems) {
      break
    }
    if (!item.imageUrl) {
      continue
    }
    const productKey = await computeProductKey(item.link, item.imageUrl)
    if (wantedKeys && wantedKeys.size > 0 && !wantedKeys.has(productKey)) {
      continue
    }
    selectedItems.push({
      itemId: item.itemId,
      itemGroupId: item.itemGroupId,
      title: item.title,
      description: item.description || item.title,
      link: item.link || feedUrl,
      imageUrl: item.imageUrl,
      price: item.price || defaultPrice,
      availability: item.availability,
      brand: item.brand,
      color: item.color,
      size: item.size,
      productKey,
    })
  }

  if (selectedItems.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'No eligible feed products with images found.' })
  }

  const catalogResults = []
  if (publishToCatalog) {
    for (const target of rawTargets) {
      if (!target.accountId) {
        continue
      }
      const batchResult = await pushCatalogBatchWithDb(db, creds, userId, {
        accountId: target.accountId,
        catalogId: target.catalogId,
        catalogType: 'RETAIL',
        country,
        language,
        operation: 'UPSERT',
        items: selectedItems.map(item => ({
          item_id: item.itemId,
          attributes: {
            title: item.title,
            description: item.description,
            link: item.link,
            image_link: item.imageUrl,
            price: item.price,
            availability: item.availability,
            ...(item.itemGroupId ? { item_group_id: item.itemGroupId } : {}),
            ...(item.brand ? { brand: item.brand } : {}),
            ...(item.color ? { color: item.color } : {}),
            ...(item.size ? { size: item.size } : {}),
          },
        })),
      })
      catalogResults.push(batchResult)
    }
  }

  let pinResults = null
  if (publishAsPin) {
    const pinTargets = normalizePublishTargets(
      rawTargets
        .filter(t => t.accountId && t.boardId)
        .map(t => ({ accountId: t.accountId, boardId: t.boardId!, boardName: t.boardName })),
    )
    if (pinTargets.length > 0) {
      pinResults = await publishFromFeedUrl(db, creds, userId, {
        feedUrl,
        targets: pinTargets,
        productKeys: selectedItems.map(i => i.productKey),
        maxItems: Math.min(selectedItems.length, 5),
        includeLink: body?.includePinLink === true,
      })
    }
  }

  return {
    ok: true,
    itemCount: selectedItems.length,
    catalogResults,
    pinResults,
  }
})
