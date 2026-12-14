export interface ParsedFeedItem {
  guid: string
  itemId: string
  title: string
  link: string | null
  description: string | null
  imageUrl: string | null
  price: string | null
  availability: 'in stock' | 'out of stock' | 'preorder'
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

  const decoded = decodeEntities(block)
  const imgMatch = decoded.match(/<img\b[^>]*?(?:src|data-src)=["']([^"']+)["']/i)
  if (imgMatch?.[1]) {
    return normalizeImageCandidate(imgMatch[1])
  }

  return null
}

function normalizeAvailability(raw: string): 'in stock' | 'out of stock' | 'preorder' {
  const val = raw.trim().toLowerCase()
  if (val.includes('out')) {
    return 'out of stock'
  }
  if (val.includes('preorder') || val.includes('pre-order')) {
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
      attachments?: Array<{ url?: string; mime_type?: string }>
    }>
  }

  const items: ParsedFeedItem[] = []
  for (const item of data.items ?? []) {
    const link = item.url || item.external_url || null
    const rawTitle = item.title || item.summary || item.content_text || ''
    const title = stripHtml(rawTitle, 100)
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
      title,
      link: link && isHttpUrl(link) ? link : null,
      description,
      imageUrl,
      price,
      availability,
    })
  }

  return {
    title: data.title ? stripHtml(data.title, 120) : null,
    ttlMinutes: null,
    items,
  }
}

function parseXmlFeed(xml: string): ParsedFeed {
  const ttlRaw = extractTag(xml, 'ttl')
  const ttlParsed = ttlRaw ? Number.parseInt(ttlRaw, 10) : Number.NaN
  const ttlMinutes = Number.isFinite(ttlParsed) && ttlParsed > 0 ? ttlParsed : null

  const isAtom = /<entry[\s>]/i.test(xml) && !/<item[\s>]/i.test(xml)
  const blocks = xml.match(isAtom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi) ?? []
  const items: ParsedFeedItem[] = []

  for (const block of blocks) {
    const title = stripHtml(extractTag(block, 'title'), 100)
    if (!title) {
      continue
    }

    let link = ''
    if (isAtom) {
      const linkTags = block.match(/<link\b[^>]*>/gi) ?? []
      const alternateTag = linkTags.find(t => !extractAttr(t, 'rel') || extractAttr(t, 'rel') === 'alternate')
      link = alternateTag ? decodeEntities(extractAttr(alternateTag, 'href')) : ''
    } else {
      link = decodeEntities(extractTag(block, 'link'))
    }

    const rawGuid = isAtom ? extractTag(block, 'id') : extractTag(block, 'guid')
    const guid = stripHtml(rawGuid || link || title, 512)
    const rawProductId = extractTag(block, 'g:id') || extractTag(block, 'sku') || rawGuid
    const itemId = stripHtml(rawProductId || guid, 64).replace(/[^a-zA-Z0-9_-]/g, '-') || 'item'
    const rawDesc = isAtom
      ? (extractTag(block, 'summary') || extractTag(block, 'content'))
      : (extractTag(block, 'description') || extractTag(block, 'content:encoded'))

    const description = rawDesc ? stripHtml(rawDesc, 800) : null
    const imageUrl = extractFirstImageUrl(block)
    const rawPrice = extractTag(block, 'g:price') || extractTag(block, 'price')
    const rawAvailability = extractTag(block, 'g:availability') || extractTag(block, 'availability')

    items.push({
      guid,
      itemId,
      title,
      link: link && isHttpUrl(link) ? link : null,
      description,
      imageUrl,
      price: rawPrice ? normalizePrice(rawPrice) : null,
      availability: normalizeAvailability(rawAvailability || 'in stock'),
    })
  }

  const headerSection = xml.split(isAtom ? /<entry[\s>]/i : /<item[\s>]/i)[0] ?? ''
  const feedTitle = stripHtml(extractTag(headerSection, 'title'), 120) || null

  return {
    title: feedTitle,
    ttlMinutes,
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
