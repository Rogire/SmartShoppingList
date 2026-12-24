import * as cheerio from 'cheerio'

import { parsePrice } from './price.ts'
import type { Candidate, Marketplace } from '../types/types.ts'

type Root = ReturnType<typeof cheerio.load>

const TRACKING_PARAMS = new Set([
  'abt',
  'ad',
  'algo',
  'athena',
  'crid',
  'dib',
  'extraParams',
  'gclid',
  'itemid',
  'item_id',
  'mcid',
  'msclkid',
  'ovpr',
  'pdp_ext_f',
  'pdp_filters',
  'pdp_npi',
  'pvid',
  'ref',
  'ref_src',
  'ref_url',
  'scid',
  'sid',
  'spm',
  'th',
  'utm',
  'wid',
])

const TRACKING_PREFIXES = ['utm_']

export function detectSite(url: URL): Marketplace | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, '')

  if (
    host === 'meli.la' ||
    /(^|\.)mercadolivre\.com(\.br)?$/.test(host)
  ) {
    return 'mercadolivre'
  }

  if (/^amazon\.(com(\.br)?|co\.jp|de|fr|it|es|in|co\.uk)$/.test(host)) {
    return 'amazon'
  }

  if (/(^|\.)aliexpress\.com$/.test(host)) {
    return 'aliexpress'
  }

  if (/^shopee\.com(\.br)?$/.test(host) || /^shopee\./.test(host)) {
    return 'shopee'
  }

  return null
}

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase()
  return (
    TRACKING_PARAMS.has(lower) ||
    TRACKING_PREFIXES.some((prefix) => lower.startsWith(prefix))
  )
}

const MARKETPLACE_STORE_NAMES: Record<Marketplace, string> = {
  mercadolivre: 'Mercado Livre',
  amazon: 'Amazon',
  aliexpress: 'AliExpress',
  shopee: 'Shopee',
}

/** Nome da loja derivado da origem do link, sem inferir conteúdo da página. */
export function storeFromUrl(url: URL): string | undefined {
  const site = detectSite(url)
  return site ? MARKETPLACE_STORE_NAMES[site] : undefined
}

export function extractSiteId(url: URL): string | null {
  const site = detectSite(url)
  const path = url.pathname

  if (site === 'mercadolivre') {
    const match = path.match(/\/(?:p\/)?(MLB\d{6,})/i)
    return match?.[1] ?? null
  }

  if (site === 'amazon') {
    const match =
      path.match(/\/dp\/([A-Z0-9._-]{10})/i) ??
      path.match(/\/gp\/product\/([A-Z0-9._-]+)/i)
    return match?.[1] ?? url.searchParams.get('asin') ?? null
  }

  if (site === 'aliexpress') {
    const match = path.match(/\/item\/(\d+)\.html/i)
    return match?.[1] ?? url.searchParams.get('itemId') ?? null
  }

  if (site === 'shopee') {
    const match =
      path.match(/\/i\.(\d+)\.(\d+)/) ??
      path.match(/\.(\d{6,})\.(\d+)(?:\.|$)/)
    if (match) {
      return `${match[1]}.${match[2]}`
    }
    const itemId = url.searchParams.get('item_id')
    const shopId = url.searchParams.get('shop_id')
    return itemId && shopId ? `${shopId}.${itemId}` : itemId ?? shopId ?? null
  }

  return null
}

export function canonicalizeUrl(url: URL): {
  url: string
  site: Marketplace | null
  sourceId: string | null
} {
  const canonical = new URL(url.toString())
  for (const key of [...canonical.searchParams.keys()]) {
    if (isTrackingParam(key)) {
      canonical.searchParams.delete(key)
    }
  }

  return {
    url: canonical.toString(),
    site: detectSite(canonical),
    sourceId: extractSiteId(canonical),
  }
}

function cleanText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > 0 ? text : undefined
}

function firstText(
  $: Root,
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

function firstMeta($: Root, selectors: string[]): string | undefined {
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

function absoluteUrl(value: string | undefined, baseUrl: string): string | undefined {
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

function imageUrl(
  $: Root,
  baseUrl: string,
  metaSelectors: string[] = ['og:image', 'twitter:image'],
  imageSelector: string = 'img[src]',
): string | undefined {
  const meta = firstMeta($, metaSelectors)
  if (meta) {
    return absoluteUrl(meta, baseUrl)
  }

  return absoluteUrl($(imageSelector).first().attr('src'), baseUrl)
}

function makeCandidate(input: {
  title?: string
  store?: string
  price?: number | null
  currency?: string
  imageUrl?: string
  source: string
  confidence: number
  warnings?: string[]
}): Candidate {
  return {
    title: input.title,
    store: input.store,
    price: input.price ?? null,
    currency: input.currency,
    imageUrl: input.imageUrl,
    source: input.source,
    confidence: input.confidence,
    warnings: input.warnings ?? [],
  }
}

export interface SiteAdapter {
  site: Marketplace
  matches(url: URL): boolean
  extract(html: string, baseUrl: string): Candidate | null
}

const mercadoLivreAdapter: SiteAdapter = {
  site: 'mercadolivre',
  matches: (url) => detectSite(url) === 'mercadolivre',
  extract(html, baseUrl) {
    const $ = cheerio.load(html)
    const title = firstText($, [
      '#productTitle',
      'h1',
      '[itemprop="name"]',
      '[itemprop="productName"]',
    ])
    const priceText = firstText($, [
      '.price-tag__price .price-tag__amount',
      '.price-tag__amount',
      '[itemprop="price"]',
      '[itemprop="priceAmount"]',
      '[data-testid="price"]',
      '.price',
    ])
    const price = priceText ? parsePrice(priceText, 'BRL') : null
    const store = firstMeta($, ['og:site_name', 'application-name']) ?? 'Mercado Livre'
    const image = imageUrl($, baseUrl)

    if (!title && price === null) {
      return null
    }

    return makeCandidate({
      title,
      store,
      price,
      currency: 'BRL',
      imageUrl: image,
      source: 'mercadolivre',
      confidence: price !== null ? 0.85 : 0.45,
      warnings: price === null ? ['Seletores do Mercado Livre sem preço.'] : [],
    })
  },
}

const amazonAdapter: SiteAdapter = {
  site: 'amazon',
  matches: (url) => detectSite(url) === 'amazon',
  extract(html, baseUrl) {
    const $ = cheerio.load(html)
    const container =
      $('#corePrice_feature_div, #price, [data-testid="price"]').first() ??
      null

    let priceText: string | undefined
    if (container && container.length > 0) {
      const offscreen = container.find('.a-offscreen').first().text().trim()
      if (offscreen) {
        priceText = offscreen
      } else {
        const whole = container.find('.a-price-whole').first().text().trim()
        const decimal = container.find('.a-price-decimal').first().text().trim()
        const fraction = container.find('.a-price-fraction').first().text().trim()
        if (whole || fraction) {
          priceText = `${whole}${decimal}${fraction}`
        }
      }
    }

    if (!priceText) {
      priceText = firstText($, [
        '.a-price .a-offscreen',
        '#price',
        '[itemprop="price"]',
        '.price',
      ])
    }

    const title = firstText($, [
      '#productTitle',
      'h1',
      '[itemprop="name"]',
      '[itemprop="productName"]',
    ])
    const store =
      firstText($, ['#sellerDisplayName', '#bylineInfo']) ??
      firstMeta($, ['og:site_name', 'application-name']) ??
      'Amazon'
    const image =
      imageUrl($, baseUrl) ??
      absoluteUrl($('#imgTagWrapperDiv img').first().attr('src'), baseUrl)
    const price = priceText ? parsePrice(priceText, 'BRL') : null

    if (!title && price === null) {
      return null
    }

    return makeCandidate({
      title,
      store,
      price,
      currency: 'BRL',
      imageUrl: image,
      source: 'amazon',
      confidence: price !== null ? 0.85 : 0.45,
      warnings: price === null ? ['Seletores da Amazon sem preço.'] : [],
    })
  },
}

const aliexpressAdapter: SiteAdapter = {
  site: 'aliexpress',
  matches: (url) => detectSite(url) === 'aliexpress',
  extract(html, baseUrl) {
    const $ = cheerio.load(html)
    const title = firstText($, [
      'h1',
      '[itemprop="name"]',
      '.product-title',
      '[itemprop="productName"]',
    ])
    const priceText = firstText($, [
      '.product-price-value',
      '.price-value',
      '#sku-price',
      '[itemprop="price"]',
      '[itemprop="priceAmount"]',
      '.price',
    ])
    const price = priceText ? parsePrice(priceText, 'BRL') : null
    const store = firstMeta($, ['og:site_name', 'application-name']) ?? 'AliExpress'
    const image = imageUrl($, baseUrl)

    if (!title && price === null) {
      return null
    }

    return makeCandidate({
      title,
      store,
      price,
      currency: 'BRL',
      imageUrl: image,
      source: 'aliexpress',
      confidence: price !== null ? 0.85 : 0.45,
      warnings: price === null ? ['Seletores do AliExpress sem preço.'] : [],
    })
  },
}

const shopeeAdapter: SiteAdapter = {
  site: 'shopee',
  matches: (url) => detectSite(url) === 'shopee',
  extract(html, baseUrl) {
    const $ = cheerio.load(html)
    const title = firstText($, [
      'h1',
      '[itemprop="name"]',
      '.product-title',
      '[itemprop="productName"]',
    ])
    const priceText = firstText($, [
      '.LastProductPrice',
      '[data-testid="price"]',
      '[itemprop="price"]',
      '[itemprop="priceAmount"]',
      '.price',
    ])
    const price = priceText ? parsePrice(priceText, 'BRL') : null
    const store = firstMeta($, ['og:site_name', 'application-name']) ?? 'Shopee'
    const image = imageUrl($, baseUrl)

    if (!title && price === null) {
      return null
    }

    return makeCandidate({
      title,
      store,
      price,
      currency: 'BRL',
      imageUrl: image,
      source: 'shopee',
      confidence: price !== null ? 0.85 : 0.45,
      warnings: price === null ? ['Seletores da Shopee sem preço.'] : [],
    })
  },
}

export const siteAdapters: SiteAdapter[] = [
  mercadoLivreAdapter,
  amazonAdapter,
  aliexpressAdapter,
  shopeeAdapter,
]

export function getSiteAdapter(url: URL): SiteAdapter | null {
  return siteAdapters.find((adapter) => adapter.matches(url)) ?? null
}

export function extractFromSite(
  html: string,
  baseUrl: string,
): Candidate | null {
  const url = new URL(baseUrl)
  return getSiteAdapter(url)?.extract(html, baseUrl) ?? null
}