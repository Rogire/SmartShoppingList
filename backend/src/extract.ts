import * as cheerio from 'cheerio'

import { parsePrice } from './price.ts'
import { safeHttpUrl } from './url.ts'
import { fetchStaticHtml, fetchWithBrowser, type FetchHtml, type FetchedHtml } from './fetch.ts'
import { extractFromSite } from './sites.ts'
import { canonicalizeUrl } from './canonical.ts'
import { isVerificationPage } from './verification.ts'
import type {
  Candidate,
  ExtractionResult,
  ExtractedProduct,
} from '../types/types.ts'

export { canonicalizeUrl }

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

  const distinctPrices = new Set(
    priced.map((candidate) => `${candidate.price}:${candidate.currency ?? ''}`),
  )
  if (distinctPrices.size > 1) {
    warnings.push(
      'Múltiplos preços distintos encontrados; confirme o preço escolhido.',
    )
  }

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
  const siteCandidate = extractFromSite(html, baseUrl)
  const jsonLd = extractFromJsonLd(html, baseUrl)
  const meta = extractFromMeta(html, baseUrl)
  const selectors = extractFromSelectors(html, baseUrl)
  return mergeCandidates(
    [siteCandidate, jsonLd, meta, selectors].filter(
      (candidate): candidate is Candidate => candidate !== null,
    ),
  )
}

function normalizeFetchedHtml(
  value: FetchedHtml | string,
  fallback: URL,
): FetchedHtml {
  return typeof value === 'string'
    ? { html: value, finalUrl: fallback.href }
    : value
}

function uniqueWarnings(...groups: string[][]): string[] {
  return [...new Set(groups.flat())]
}

function withCanonicalContext(
  product: ExtractedProduct,
  fetched: FetchedHtml,
): ExtractedProduct {
  const canonical = canonicalizeUrl(fetched.finalUrl)
  return {
    ...product,
    finalUrl: fetched.finalUrl,
    canonicalUrl: canonical.url,
    site: canonical.site,
  }
}

function successResult(
  product: ExtractedProduct,
  fetched: FetchedHtml,
  warnings: string[],
): ExtractionResult {
  const canonical = canonicalizeUrl(fetched.finalUrl)
  const enriched = withCanonicalContext(product, fetched)

  return {
    status: 'success',
    product: enriched,
    finalUrl: fetched.finalUrl,
    canonicalUrl: canonical.url,
    site: canonical.site,
    warnings: uniqueWarnings(product.warnings, warnings),
  }
}

function failedResult(
  status: ExtractionResult['status'],
  reason: ExtractionResult['reason'],
  message: string,
  fetched?: FetchedHtml,
  warnings: string[] = [],
): ExtractionResult {
  const canonical = fetched ? canonicalizeUrl(fetched.finalUrl) : undefined

  return {
    status,
    product: null,
    reason,
    message,
    finalUrl: fetched?.finalUrl,
    canonicalUrl: canonical?.url,
    site: canonical?.site,
    warnings,
  }
}

function looksLikeBlocked(html: string): boolean {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .toLowerCase()

  return (
    /just a moment|verify you are human|verifique sua conta|confirme sua conta|erro de tráfego|erro de trafego|tráfego anormal|traffic error|access denied|error 403|captcha|automation.*blocked|please enable javascript/i.test(
      text,
    )
  )
}

export interface ExtractWithFallbackOptions {
  fetchHtml?: FetchHtml
  browserFetch?: FetchHtml
  useBrowser?: boolean
  authenticate?: (url: URL) => Promise<FetchedHtml | null>
}

const LOGIN_REQUIRED_MESSAGE =
  'Faça login na plataforma para continuar. Abra a janela do navegador e confirme o login; depois tente novamente.'

export async function extractWithFallback(
  url: string,
  options: ExtractWithFallbackOptions = {},
): Promise<ExtractionResult> {
  const safe = safeHttpUrl(url)
  if (!safe) {
    return failedResult(
      'failed',
      'invalid_url',
      'URL inválida ou não permitida.',
    )
  }

  const fetchHtml = options.fetchHtml ?? fetchStaticHtml
  const browserFetch = options.browserFetch ?? fetchWithBrowser

  let staticHtml: FetchedHtml | null = null
  try {
    staticHtml = normalizeFetchedHtml(await fetchHtml(safe), safe)
  } catch {
    staticHtml = null
  }

  const staticProduct = staticHtml
    ? extractFromHtml(staticHtml.html, staticHtml.finalUrl)
    : null

  if (staticProduct) {
    return successResult(staticProduct, staticHtml, [])
  }

  const warnings: string[] = []
  let staticBlocked = false

  if (!staticHtml) {
    warnings.push('Fetch estático falhou; tentando navegador.')
  } else if (isVerificationPage(staticHtml.html, staticHtml.finalUrl)) {
    staticBlocked = true
    warnings.push(
      'Página estática é de verificação/login; tentando navegador autenticado.',
    )
  } else if (looksLikeBlocked(staticHtml.html)) {
    staticBlocked = true
    warnings.push(
      'Página estática parece de verificação/bloqueio; tentando navegador.',
    )
  } else {
    warnings.push('HTML estático não trouxe preço; tentando navegador.')
  }

  if (options.useBrowser === false) {
    if (staticBlocked && staticHtml) {
      return failedResult(
        'blocked',
        'blocked',
        'A página bloqueou a leitura automática ou exigiu verificação.',
        staticHtml,
        warnings,
      )
    }

    if (staticHtml) {
      return failedResult(
        'failed',
        'no_price',
        'Não foi possível localizar o preço no HTML informado.',
        staticHtml,
        warnings,
      )
    }

    return failedResult(
      'failed',
      'fetch_failed',
      'Não foi possível carregar a URL.',
      undefined,
      warnings,
    )
  }

  let authenticationTried = false
  let authenticationFailed = false
  let authenticated: FetchedHtml | null = null

  const attemptAuthentication = async (): Promise<FetchedHtml | null> => {
    if (!options.authenticate || authenticationTried) return authenticated
    authenticationTried = true

    try {
      authenticated = await options.authenticate(safe)
    } catch (error) {
      authenticationFailed = true
      warnings.push(
        `Falha ao abrir o navegador para login: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
      return null
    }

    return authenticated
  }

  if (
    isVerificationPage(staticHtml?.html ?? '', staticHtml?.finalUrl ?? '') &&
    options.authenticate
  ) {
    const result = await attemptAuthentication()

    if (result) {
      const product = extractFromHtml(result.html, result.finalUrl)

      if (product) {
        return successResult(product, result, [
          ...warnings,
          'Preço obtido após login/autenticação.',
        ])
      }

      if (isVerificationPage(result.html, result.finalUrl)) {
        return failedResult(
          'requires_login',
          'login_required',
          LOGIN_REQUIRED_MESSAGE,
          result,
          warnings,
        )
      }

      return failedResult(
        'blocked',
        'blocked',
        'A página de autenticação não trouxe o preço do anúncio.',
        result,
        warnings,
      )
    }

    if (authenticationFailed) {
      return failedResult(
        'failed',
        'browser_unavailable',
        'Não foi possível abrir o navegador para login. Verifique se ele está disponível e tente novamente.',
        staticHtml,
        warnings,
      )
    }

    return failedResult(
      'requires_login',
      'login_required',
      LOGIN_REQUIRED_MESSAGE,
      staticHtml,
      warnings,
    )
  }

  try {
    const browserHtml = normalizeFetchedHtml(await browserFetch(safe), safe)
    const browserProduct = extractFromHtml(
      browserHtml.html,
      browserHtml.finalUrl,
    )

    if (browserProduct) {
      return successResult(browserProduct, browserHtml, [
        ...warnings,
        'Preço obtido com navegador renderizado.',
      ])
    }

    if (isVerificationPage(browserHtml.html, browserHtml.finalUrl)) {
      if (!options.authenticate) {
        return failedResult(
          'blocked',
          'blocked',
          'A página bloqueou a leitura automática ou exigiu verificação.',
          browserHtml,
          [...warnings, 'O navegador também retornou uma página de verificação/bloqueio.'],
        )
      }

      const result = await attemptAuthentication()

      if (result) {
        const product = extractFromHtml(result.html, result.finalUrl)

        if (product) {
          return successResult(product, result, [
            ...warnings,
            'Preço obtido após login/autenticação.',
          ])
        }

        if (isVerificationPage(result.html, result.finalUrl)) {
          return failedResult(
            'requires_login',
            'login_required',
            LOGIN_REQUIRED_MESSAGE,
            result,
            [...warnings, 'O navegador continuou na página de verificação após o login.'],
          )
        }

        return failedResult(
          'blocked',
          'blocked',
          'A página de autenticação não trouxe o preço do anúncio.',
          result,
          [...warnings, 'A página de autenticação não trouxe o preço do anúncio.'],
        )
      }

      if (authenticationFailed) {
        return failedResult(
          'failed',
          'browser_unavailable',
          'Não foi possível abrir o navegador para login. Verifique se ele está disponível e tente novamente.',
          browserHtml,
          warnings,
        )
      }

      return failedResult(
        'requires_login',
        'login_required',
        LOGIN_REQUIRED_MESSAGE,
        browserHtml,
        [...warnings, 'O navegador continuou na página de verificação após o login.'],
      )
    }

    if (looksLikeBlocked(browserHtml.html)) {
      return failedResult(
        'blocked',
        'blocked',
        'A página bloqueou a leitura automática ou exigiu verificação.',
        browserHtml,
        [...warnings, 'O navegador também retornou uma página de verificação/bloqueio.'],
      )
    }
  } catch {
    warnings.push('Navegador indisponível ou não conseguiu carregar a página.')
  }

  if (staticBlocked && staticHtml) {
    return failedResult(
      'blocked',
      'blocked',
      'A página bloqueou a leitura automática ou exigiu verificação.',
      staticHtml,
      warnings,
    )
  }

  if (staticHtml) {
    return failedResult(
      'failed',
      'no_price',
      'Não foi possível localizar o preço no HTML informado.',
      staticHtml,
      warnings,
    )
  }

  return failedResult(
    'failed',
    'fetch_failed',
    'Não foi possível carregar a URL.',
    undefined,
    warnings,
  )
}

export async function extractFromUrl(
  url: string,
  fetchHtml: FetchHtml = fetchStaticHtml,
): Promise<ExtractedProduct | null> {
  const result = await extractWithFallback(url, { fetchHtml })
  return result.product
}