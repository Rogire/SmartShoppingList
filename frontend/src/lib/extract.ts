export interface ExtractedProduct {
  title: string
  store: string
  price: number
  imageUrl?: string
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