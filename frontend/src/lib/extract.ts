export interface ExtractedProduct {
  title: string
  store: string
  price: number
  imageUrl?: string
}

export interface ProductSuggestion {
  title: string
  store: string
  price: string
}

const API_URL = import.meta.env.VITE_API_URL as string | undefined

/**
 * Calls the backend extraction endpoint when it is configured.
 * Until the backend exists this returns null and the form falls back to
 * manual entry (the link is still saved with the item).
 */
export async function extractProduct(url: string): Promise<ExtractedProduct | null> {
  if (!API_URL) return null

  try {
    const response = await fetch(`${API_URL}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    })

    if (!response.ok) return null

    const data = (await response.json()) as Partial<ExtractedProduct>
    if (
      !data.title ||
      typeof data.price !== 'number' ||
      !Number.isFinite(data.price)
    ) {
      return null
    }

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
  return Boolean(API_URL)
}

/**
 * Builds a starting point for manual entry from a URL, so the user does not
 * have to fill every field when the extraction is unavailable or fails.
 */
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