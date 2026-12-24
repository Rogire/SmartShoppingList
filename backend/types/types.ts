export type Marketplace =
  | 'mercadolivre'
  | 'amazon'
  | 'aliexpress'
  | 'shopee'

export type ExtractionStatus = 'success' | 'blocked' | 'failed'

export type ExtractionReason =
  | 'invalid_url'
  | 'fetch_failed'
  | 'no_price'
  | 'blocked'
  | 'browser_unavailable'
  | 'login_required'
  | 'captcha'

export interface ExtractedProduct {
  title: string
  store: string
  price: number
  currency: string
  imageUrl?: string
  source: string
  confidence: number
  warnings: string[]
  site?: Marketplace | null
  finalUrl?: string
  canonicalUrl?: string
  priceType?: 'regular' | 'discounted' | 'unknown'
  originalPrice?: number
}

export interface Candidate {
  title?: string
  store?: string
  price?: number | null
  currency?: string
  imageUrl?: string
  source: string
  confidence: number
  warnings: string[]
  priceType?: 'regular' | 'discounted' | 'unknown'
  originalPrice?: number
}

export interface ExtractionResult {
  status: ExtractionStatus
  product: ExtractedProduct | null
  reason?: ExtractionReason
  message?: string
  requiresManual?: boolean
  finalUrl?: string
  canonicalUrl?: string
  site?: Marketplace | null
  warnings: string[]
}

export interface CanonicalUrl {
  url: string
  site: Marketplace | null
  sourceId: string | null
}
