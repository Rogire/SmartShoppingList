import type { ExtractedProduct, ProductSuggestion } from '../types/types'
import { extractProduct as extractProductFromApi } from '../services/api'

export async function extractProduct(url: string): Promise<ExtractedProduct | null> {
  try {
    const data = await extractProductFromApi(url)
    if (!data) return null

    return {
      title: data.title,
      store: data.store ?? '',
      price: data.price,
      imageUrl: data.imageUrl ?? undefined,
    }
  } catch {
    return null
  }
}

export function isExtractionConfigured(): boolean {
  return true
}

const STORE_BY_HOST: Array<{ pattern: RegExp; store: string }> = [
  { pattern: /(^|\.)mercadolivre\.com(\.br)?$/, store: 'Mercado Livre' },
  { pattern: /^meli\.la$/, store: 'Mercado Livre' },
  { pattern: /^amazon\.(com(\.br)?|co\.jp|de|fr|it|es|in|co\.uk)$/, store: 'Amazon' },
  { pattern: /(^|\.)aliexpress\.com$/, store: 'AliExpress' },
  { pattern: /^shopee\.com(\.br)?$/, store: 'Shopee' },
]

export function storeFromUrl(rawUrl: string): string | undefined {
  try {
    const url = new URL(rawUrl)
    const host = url.hostname.toLowerCase().replace(/^www\./, '')

    const match = STORE_BY_HOST.find(({ pattern }) => pattern.test(host))
    return match?.store
  } catch {
    return undefined
  }
}

export function suggestFromUrl(url: string): ProductSuggestion {
  try {
    const parsed = new URL(url)
    const segments = parsed.pathname.split('/').filter(Boolean)
    const last = decodeURIComponent(segments[segments.length - 1] ?? '')
    const title = last.replace(/[-_+]+/g, ' ').trim() || parsed.hostname

    return {
      title,
      store: storeFromUrl(url) ?? parsed.hostname.replace(/^www\./, ''),
      price: '',
    }
  } catch {
    return { title: '', store: '', price: '' }
  }
}