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

export function suggestFromUrl(url: string): ProductSuggestion {
  try {
    const parsed = new URL(url)
    const segments = parsed.pathname.split('/').filter(Boolean)
    const last = decodeURIComponent(segments[segments.length - 1] ?? '')
    const title = last.replace(/[-_+]+/g, ' ').trim() || parsed.hostname

    return {
      title,
      store: parsed.hostname.replace(/^www\./, ''),
      price: '',
    }
  } catch {
    return { title: '', store: '', price: '' }
  }
}