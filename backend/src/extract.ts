import * as cheerio from 'cheerio'

import { parsePrice } from './price.ts'
import { safeHttpUrl } from './url.ts'

export interface ExtractedProduct {
  title: string
  store: string
  price: number
  currency: string
  imageUrl?: string
  source: string
  confidence: number
  warnings: string[]
}

interface Candidate {
  title?: string
  store?: string
  price?: number | null
  currency?: string
  imageUrl?: string
  source: string
  confidence: number
  warnings: string[]
}

type JsonObject = Record<string, unknown>

function cleanText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > 0 ? text : undefined
}

function asRecord(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonObject)
    : null
}

function readText(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }

  return cleanText(value)
}

function readImage(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const image = readImage(item)
      if (image) {
        return image
      }
    }
    return undefined
  }

  const record = asRecord(value)
  if (record) {
    return readImage(record.url ?? record.contentUrl ?? record['@id'])
  }

  return cleanText(value)
}

function readStore(value: unknown): string | undefined {
  const record = asRecord(value)
  if (!record) {
    return readText(value)
  }

  return readText(record.name) ?? readText(record.legalName)
}

function firstOffer(value: unknown): JsonObject | null {
  const record = asRecord(value)
  if (record) {
    if (record.price !== undefined || record.lowPrice !== undefined) {
      return record
    }

    return firstOffer(record.hasOffers)
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const offer = firstOffer(item)
      if (offer) {
        return offer
      }
    }
  }

  return null
}

function readNumber(value: unknown, currency?: string): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null
  }

  if (typeof value === 'string') {
    return parsePrice(value, currency ?? 'BRL')
  }

  const record = asRecord(value)
  if (record) {
    return readNumber(record.value ?? record.amount ?? record.price, currency)
  }

  return null
}

function normalizeCurrency(value: string | undefined): string | undefined {
  const normalized = value?.trim().toUpperCase()
  return normalized && /^[A-Z]{3}$/.test(normalized) ? normalized : undefined
}

function absoluteUrl(
  value: string | undefined,
  baseUrl: string,
): string | undefined {
  if (!value || value.startsWith('data:')) {
    return undefined
  }

  try {
    const url = new URL(value, baseUrl)
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.toString()
      : undefined
  } catch {
    return undefined
  }
}

function collectJsonLdObjects(
  value: unknown,
  output: JsonObject[],
  seen: Set<object> = new Set(),
): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectJsonLdObjects(item, output, seen)
    }
    return
  }

  const record = asRecord(value)
  if (!record || seen.has(record)) {
    return
  }

  seen.add(record)
  output.push(record)

  for (const key of [
    '@graph',
    'mainEntity',
    'item',
    'offers',
    'hasOfferCatalog',
    'brand',
    'seller',
    'publisher',
  ]) {
    if (key in record) {
      collectJsonLdObjects(record[key], output, seen)
    }
  }
}

function candidateFromProduct(
  product: JsonObject,
  baseUrl: string,
): Candidate | null {
  const offer = firstOffer(product.offers)
  if (!offer) {
    return null
  }

  const currency =
    normalizeCurrency(readText(offer.priceCurrency)) ??
    normalizeCurrency(readText(offer.currency))
  const price = readNumber(
    offer.price ?? offer.lowPrice ?? offer.highPrice,
    currency ?? 'BRL',
  )

  if (price === null) {
    return null
  }

  const image = readImage(product.image ?? product.imageUrl ?? offer.image)
  const warnings: string[] = []

  if (!readText(product.name)) {
    warnings.push('JSON-LD sem nome do produto.')
  }

  if (!image) {
    warnings.push('JSON-LD sem imagem.')
  }

  if (!currency) {
    warnings.push('JSON-LD sem moeda; usando BRL.')
  }

  return {
    title: readText(product.name),
    store:
      readStore(product.brand) ??
      readStore(product.seller) ??
      readStore(product.manufacturer) ??
      readStore(product.provider),
    price,
    currency: currency ?? 'BRL',
    imageUrl: image ? absoluteUrl(image, baseUrl) : undefined,
    source: 'json-ld',
    confidence: image ? 0.9 : 0.8,
    warnings,
  }
}

export function extractFromJsonLd(
  html: string,
  baseUrl: string,
): Candidate | null {
  const $ = cheerio.load(html)
  const candidates: Candidate[] = []

  $('script[type="application/ld+json"]').each((_, element) => {
    const raw = $(element).text().trim()
    if (!raw) {
      return
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return
    }

    const objects: JsonObject[] = []
    collectJsonLdObjects(parsed, objects)

    for (const object of objects) {
      const candidate = candidateFromProduct(object, baseUrl)
      if (candidate) {
        candidates.push(candidate)
      }
    }
  })

  return candidates.find(
    (candidate) => candidate.title && candidate.price !== null,
  ) ?? candidates[0] ?? null
}

function firstMeta(
  $: ReturnType<typeof cheerio.load>,
  selectors: string[],
): string | undefined {
  for (const selector of selectors) {
    const value = $(`meta[property="${selector}"], meta[name="${selector}"]`)
      .first()
      .attr('content')
      ?.trim()

    if (value) {
      return value
    }
  }

  return undefined
}

export function extractFromMeta(
  html: string,
  baseUrl: string,
): Candidate | null {
  const $ = cheerio.load(html)
  const title =
    firstMeta($, ['og:title', 'twitter:title']) ??
    cleanText($('title').first().text())
  const store =
    firstMeta($, ['og:site_name', 'application-name']) ??
    new URL(baseUrl).hostname.replace(/^www\./, '')
  const image = firstMeta($, ['og:image', 'twitter:image'])
  const priceText = firstMeta($, [
    'product:price:amount',
    'og:price:amount',
    'twitter:data1',
  ])
  const currency =
    normalizeCurrency(
      firstMeta($, ['product:price:currency', 'og:price:currency']),
    ) ?? 'BRL'
  const price = priceText ? parsePrice(priceText, currency) : null

  if (!title && price === null) {
    return null
  }

  return {
    title,
    store,
    price,
    currency,
    imageUrl: image ? absoluteUrl(image, baseUrl) : undefined,
    source: 'meta',
    confidence: price !== null ? 0.75 : 0.4,
    warnings: [
      ...(image ? [] : ['Meta sem imagem.']),
      ...(price !== null ? [] : ['Meta sem preço.']),
    ],
  }
}

function firstText(
  $: ReturnType<typeof cheerio.load>,
  selectors: string[],
): string | undefined {
  for (const selector of selectors) {
    const value = $(selector).first().text().replace(/\s+/g, ' ').trim()
    if (value) {
      return value
    }
  }

  return undefined
}

function extractFromSelectors(
  html: string,
  baseUrl: string,
): Candidate | null {
  const $ = cheerio.load(html)
  const title =
    firstText($, [
      'h1',
      '[itemprop="name"]',
      '[itemprop="headline"]',
      '[itemprop="productName"]',
      'h2',
    ]) ?? firstMeta($, ['og:title', 'twitter:title'])
  const store =
    firstText($, [
      '[itemprop="brand"]',
      '[itemprop="seller"]',
      '.store',
      '[data-testid="store"]',
    ]) ?? firstMeta($, ['og:site_name', 'application-name'])
  const priceText =
    firstText($, [
      '[itemprop="price"]',
      '[itemprop="priceAmount"]',
      '.price',
      '#price',
      '[data-testid="price"]',
      '[data-testid="price-value"]',
    ]) ?? firstMeta($, [
      'product:price:amount',
      'og:price:amount',
      'twitter:data1',
    ])
  const image =
    firstMeta($, ['og:image', 'twitter:image']) ??
    absoluteUrl($('img[src]').first().attr('src'), baseUrl) ??
    absoluteUrl(
      $('link[rel="image_src"]').first().attr('href'),
      baseUrl,
    )
  const currency =
    normalizeCurrency(firstMeta($, ['product:price:currency', 'og:price:currency'])) ??
    'BRL'
  const price = priceText ? parsePrice(priceText, currency) : null

  if (!title && price === null) {
    return null
  }

  return {
    title,
    store: store ?? new URL(baseUrl).hostname.replace(/^www\./, ''),
    price,
    currency,
    imageUrl: image,
    source: 'selector',
    confidence: price !== null ? 0.65 : 0.35,
    warnings: [
      ...(image ? [] : ['Seletores sem imagem.']),
      ...(price !== null ? [] : ['Seletores sem preço.']),
    ],
  }
}

function mergeCandidates(
  candidates: Candidate[],
): ExtractedProduct | null {
  const priced = candidates.filter(
    (candidate): candidate is Candidate & { price: number } =>
      candidate.price !== null && candidate.price !== undefined,
  )
  const priceCandidate = priced[0]
  const titleCandidate =
    (priceCandidate?.title ? priceCandidate : null) ??
    candidates.find((candidate) => candidate.title) ??
    null

  if (!priceCandidate || !titleCandidate) {
    return null
  }

  const warnings = [
    ...new Set([
      ...priceCandidate.warnings,
      ...titleCandidate.warnings,
    ]),
  ]

  if (priceCandidate !== titleCandidate) {
    warnings.push('Título e preço vieram de fontes diferentes.')
  }

  return {
    title: titleCandidate.title!,
    store: titleCandidate.store ?? priceCandidate.store ?? 'Loja',
    price: priceCandidate.price,
    currency: priceCandidate.currency ?? titleCandidate.currency ?? 'BRL',
    imageUrl:
      titleCandidate.imageUrl ?? priceCandidate.imageUrl ?? undefined,
    source:
      priceCandidate === titleCandidate
        ? priceCandidate.source
        : `${priceCandidate.source}+${titleCandidate.source}`,
    confidence: Math.max(
      priceCandidate.confidence,
      titleCandidate.confidence,
    ),
    warnings,
  }
}

export function extractFromHtml(
  html: string,
  baseUrl: string,
): ExtractedProduct | null {
  const jsonLd = extractFromJsonLd(html, baseUrl)
  const meta = extractFromMeta(html, baseUrl)
  const selectors = extractFromSelectors(html, baseUrl)
  return mergeCandidates(
    [jsonLd, meta, selectors].filter(
      (candidate): candidate is Candidate => candidate !== null,
    ),
  )
}

type FetchHtml = (url: URL) => Promise<string>

async function defaultFetchHtml(url: URL): Promise<string> {
  let current = url

  for (let hop = 0; hop < 4; hop += 1) {
    const response = await fetch(current, {
      redirect: 'manual',
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'user-agent': 'SmartShoppingList/1.0',
      },
    })

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location')
      const next = location ? safeHttpUrl(new URL(location, current).href) : null
      if (!next) {
        throw new Error('Unsafe redirect')
      }
      current = next
      continue
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }

    const contentType = response.headers.get('content-type') ?? ''
    if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
      throw new Error('Response is not HTML')
    }

    return response.text()
  }

  throw new Error('Too many redirects')
}

export async function extractFromUrl(
  url: string,
  fetchHtml: FetchHtml = defaultFetchHtml,
): Promise<ExtractedProduct | null> {
  const safe = safeHttpUrl(url)
  if (!safe) {
    return null
  }

  let html: string
  try {
    html = await fetchHtml(safe)
  } catch {
    return null
  }

  return extractFromHtml(html, safe.href)
}