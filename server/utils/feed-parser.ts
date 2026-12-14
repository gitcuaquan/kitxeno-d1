export interface ParsedFeedItem {
  guid: string
  itemId: string
  itemGroupId: string | null
  title: string
  link: string | null
  description: string | null
  imageUrl: string | null
  price: string | null
  availability: 'in stock' | 'out of stock' | 'preorder'
  brand: string | null
  color: string | null
  size: string | null
}

export interface ParsedFeed {
  title: string | null
  ttlMinutes: number | null
  items: ParsedFeedItem[]
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^\[?::1\]?$/i,
  /^\[?fe80:/i,
  /^\[?f[cd][0-9a-f]{2}:/i,
]

/**
 * Validates that a feed URL uses public http(s) and does not target private/loopback networks.
 */
export function validateSafeFeedUrl(rawUrl: string): string {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid feed URL.' })
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw createError({ statusCode: 400, statusMessage: 'Feed URL must use http or https.' })
  }

  const host = parsed.hostname.toLowerCase()
  if (!host || PRIVATE_HOST_PATTERNS.some(rx => rx.test(host))) {
    throw createError({ statusCode: 400, statusMessage: 'Private or local network feed URLs are not allowed.' })
  }

  return parsed.toString()
}

function decodeEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, '\'')
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
}

function stripHtml(input: string, maxLen: number): string {
  const cleaned = decodeEntities(input)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function formatTitleWithVariants(
  rawTitle: string,
  variants: Array<string | null | undefined>,
  maxLen = 100,
): string {
  const baseTitle = stripHtml(rawTitle, 500)
  if (!baseTitle) {
    return ''
  }
  if (baseTitle.length >= maxLen) {
    return baseTitle.length > maxLen ? `${baseTitle.slice(0, maxLen - 1)}…` : baseTitle
  }

  const seenLower = new Set<string>()
  const uniqueVariants: string[] = []
  for (const variant of variants) {
    const cleaned = variant ? stripHtml(variant, 40) : ''
    if (!cleaned) {
      continue
    }
    const lower = cleaned.toLowerCase()
    if (seenLower.has(lower)) {
      continue
    }
    const presentRx = new RegExp(`(?:^|[\\s\\-–—,/|(])${escapeRegExp(cleaned)}(?:$|[\\s\\-–—,/|)])`, 'i')
    if (presentRx.test(baseTitle)) {
      continue
    }
    seenLower.add(lower)
    uniqueVariants.push(cleaned)
  }

  for (let count = uniqueVariants.length; count >= 1; count--) {
    const candidate = `${baseTitle} - ${uniqueVariants.slice(0, count).join(' / ')}`
    if (candidate.length <= maxLen) {
      return candidate
    }
  }

  return baseTitle
}

function extractTag(block: string, tagName: string): string {
  const escaped = tagName.replace(':', '\\:')
  const rx = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i')
  const match = block.match(rx)
  return match?.[1]?.trim() ?? ''
}

function extractAttr(tag: string, attrName: string): string {
  const rx = new RegExp(`${attrName}=["']([^"']+)["']`, 'i')
  return tag.match(rx)?.[1]?.trim() ?? ''
}

function normalizeImageCandidate(raw: string): string | null {
  const trimmed = decodeEntities(raw).trim()
  if (!trimmed) {
    return null
  }
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed
  return isHttpUrl(normalized) ? normalized : null
}

function extractFirstImageUrl(block: string): string | null {
  for (const tagName of ['g:image_link', 'image_link', 'g:additional_image_link', 'additional_image_link']) {
    const url = normalizeImageCandidate(extractTag(block, tagName))
    if (url) {
      return url
    }
  }

  const mediaMatches = block.match(/<(?:media:content|media:thumbnail|enclosure)\b[^>]*>/gi) ?? []
  for (const tag of mediaMatches) {
    const url = normalizeImageCandidate(extractAttr(tag, 'url'))
    const medium = extractAttr(tag, 'medium').toLowerCase()
    const type = extractAttr(tag, 'type').toLowerCase()
    if (url && (!type || type.startsWith('image/') || medium === 'image' || !medium)) {
      return url
    }
  }

  const atomEnclosure = block.match(/<link\b[^>]*rel=["']enclosure["'][^>]*>/gi) ?? []
  for (const tag of atomEnclosure) {
    const href = normalizeImageCandidate(extractAttr(tag, 'href'))
    const type = extractAttr(tag, 'type').toLowerCase()
    if (href && (!type || type.startsWith('image/'))) {
      return href
    }
  }

  const imageSubTag = extractTag(block, 'image')
  if (imageSubTag) {
    const subUrl = normalizeImageCandidate(extractTag(imageSubTag, 'url') || imageSubTag)
    if (subUrl) {
      return subUrl
    }
  }

  const decoded = decodeEntities(block)
  const imgMatch = decoded.match(/<img\b[^>]*?(?:src|data-src)=["']([^"']+)["']/i)
  if (imgMatch?.[1]) {
    return normalizeImageCandidate(imgMatch[1])
  }

  return null
}

function normalizeAvailability(raw: string): 'in stock' | 'out of stock' | 'preorder' {
  const val = raw.trim().toLowerCase().replace(/_/g, ' ')
  if (val.includes('out')) {
    return 'out of stock'
  }
  if (val.includes('preorder') || val.includes('pre-order') || val.includes('backorder')) {
    return 'preorder'
  }
  return 'in stock'
}

function normalizePrice(raw: string, currency = ''): string | null {
  const cleaned = stripHtml(raw, 40)
  if (!cleaned) {
    return null
  }
  if (/[a-z]{3}/i.test(cleaned)) {
    return cleaned.toUpperCase()
  }
  const num = cleaned.replace(/[^\d.,]/g, '')
  if (!num) {
    return null
  }
  const curr = (currency || 'USD').trim().toUpperCase()
  return `${num} ${curr}`
}

function parseJsonFeed(text: string): ParsedFeed {
  const data = JSON.parse(text) as {
    title?: string
    items?: Array<{
      id?: string
      sku?: string
      url?: string
      external_url?: string
      title?: string
      summary?: string
      content_text?: string
      content_html?: string
      image?: string
      banner_image?: string
      price?: string | number
      currency?: string
      availability?: string
      brand?: string
      color?: string
      size?: string
      variant?: string
      attachments?: Array<{ url?: string; mime_type?: string }>
    }>
  }

  const items: ParsedFeedItem[] = []
  for (const item of data.items ?? []) {
    const link = item.url || item.external_url || null
    const rawTitle = item.title || item.summary || item.content_text || ''
    const brand = item.brand ? stripHtml(item.brand, 100) || null : null
    const color = item.color ? stripHtml(item.color, 64) || null : null
    const size = item.size ? stripHtml(item.size, 32) || null : null
    const title = formatTitleWithVariants(rawTitle, [color, size, item.variant], 100)
    if (!title) {
      continue
    }

    const attachmentImage = item.attachments?.find(
      a => a.url && isHttpUrl(a.url) && (!a.mime_type || a.mime_type.startsWith('image/')),
    )?.url
    const htmlImage = item.content_html ? extractFirstImageUrl(item.content_html) : null
    const imageUrl = [item.image, item.banner_image, attachmentImage, htmlImage].find(
      u => typeof u === 'string' && isHttpUrl(u),
    ) ?? null

    const rawDesc = item.summary || item.content_text || item.content_html || ''
    const description = rawDesc ? stripHtml(rawDesc, 800) : null
    const guid = String(item.id || link || title).trim()
    const itemId = String(item.sku || item.id || guid).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || 'item'
    const price = item.price !== undefined ? normalizePrice(String(item.price), item.currency || 'USD') : null
    const availability = normalizeAvailability(item.availability || 'in stock')

    items.push({
      guid,
      itemId,
      itemGroupId: null,
      title,
      link: link && isHttpUrl(link) ? link : null,
      description,
      imageUrl,
      price,
      availability,
      brand,
      color,
      size,
    })
  }

  return {
    title: data.title ? stripHtml(data.title, 120) : null,
    ttlMinutes: null,
    items,
  }
}

/**
 * Extracts feed-level title, TTL, and Atom/RSS flavor from the XML header before the first item/entry.
 */
export function parseXmlHeader(headerXml: string, sampleBody = ''): {
  title: string | null
  ttlMinutes: number | null
  isAtom: boolean
} {
  const ttlRaw = extractTag(headerXml, 'ttl')
  const ttlParsed = ttlRaw ? Number.parseInt(ttlRaw, 10) : Number.NaN
  const ttlMinutes = Number.isFinite(ttlParsed) && ttlParsed > 0 ? ttlParsed : null
  const combined = sampleBody || headerXml
  const isAtom = /<entry[\s>]/i.test(combined) && !/<item[\s>]/i.test(combined)
  const feedTitle = stripHtml(extractTag(headerXml, 'title'), 120) || null
  return { title: feedTitle, ttlMinutes, isAtom }
}

/**
 * Parses a single RSS `<item>`, Google Shopping `<item>` (`g:*` tags), or Atom `<entry>` XML block.
 */
export function parseXmlItemBlock(block: string, isAtom: boolean): ParsedFeedItem | null {
  const rawTitle = extractTag(block, 'title') || extractTag(block, 'g:title')
  const brand = stripHtml(extractTag(block, 'g:brand') || extractTag(block, 'brand'), 100) || null
  const color = stripHtml(extractTag(block, 'g:color') || extractTag(block, 'color'), 64) || null
  const size = stripHtml(extractTag(block, 'g:size') || extractTag(block, 'size'), 32) || null
  const title = formatTitleWithVariants(rawTitle, [color, size], 100)
  if (!title) {
    return null
  }

  let link = ''
  if (isAtom) {
    const linkTags = block.match(/<link\b[^>]*>/gi) ?? []
    const alternateTag = linkTags.find(t => !extractAttr(t, 'rel') || extractAttr(t, 'rel') === 'alternate')
    link = alternateTag ? decodeEntities(extractAttr(alternateTag, 'href')) : ''
  } else {
    link = decodeEntities(extractTag(block, 'link') || extractTag(block, 'g:link'))
  }

  const googleId = extractTag(block, 'g:id')
  const rawGuid = isAtom
    ? extractTag(block, 'id')
    : (extractTag(block, 'guid') || googleId)
  const guid = stripHtml(rawGuid || link || title, 512)
  const rawProductId = googleId || extractTag(block, 'sku') || rawGuid
  const itemId = stripHtml(rawProductId || guid, 64).replace(/[^a-zA-Z0-9_-]/g, '-') || 'item'
  const itemGroupId = stripHtml(extractTag(block, 'g:item_group_id') || extractTag(block, 'item_group_id'), 64) || null
  const rawDesc = isAtom
    ? (extractTag(block, 'summary') || extractTag(block, 'content'))
    : (extractTag(block, 'description') || extractTag(block, 'g:description') || extractTag(block, 'content:encoded'))

  const description = rawDesc ? stripHtml(rawDesc, 800) : null
  const imageUrl = extractFirstImageUrl(block)
  const rawPrice = extractTag(block, 'g:price') || extractTag(block, 'price') || extractTag(block, 'g:sale_price')
  const rawAvailability = extractTag(block, 'g:availability') || extractTag(block, 'availability')

  return {
    guid,
    itemId,
    itemGroupId,
    title,
    link: link && isHttpUrl(link) ? link : null,
    description,
    imageUrl,
    price: rawPrice ? normalizePrice(rawPrice) : null,
    availability: normalizeAvailability(rawAvailability || 'in stock'),
    brand,
    color,
    size,
  }
}

function parseXmlFeed(xml: string): ParsedFeed {
  const firstEntrySplit = xml.split(/<(?:item|entry)[\s>]/i)
  const headerSection = firstEntrySplit[0] ?? xml
  const header = parseXmlHeader(headerSection, xml)
  const blocks = xml.match(header.isAtom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi) ?? []
  const items: ParsedFeedItem[] = []

  for (const block of blocks) {
    const parsed = parseXmlItemBlock(block, header.isAtom)
    if (parsed) {
      items.push(parsed)
    }
  }

  return {
    title: header.title,
    ttlMinutes: header.ttlMinutes,
    items,
  }
}

/**
 * Parses an RSS 2.0, Atom 1.0, or JSON Feed document into normalized items.
 */
export function parseFeedDocument(body: string, contentType = ''): ParsedFeed {
  const trimmed = body.trim()
  if (contentType.includes('json') || trimmed.startsWith('{')) {
    return parseJsonFeed(trimmed)
  }
  return parseXmlFeed(trimmed)
}
