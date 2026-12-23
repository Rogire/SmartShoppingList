export interface ApiItem {
  id: string
  listId: string
  title: string
  store: string
  price: number
  currency: string
  imageUrl: string | null
  url: string | null
  createdAt: string
  updatedAt: string
}

export interface ApiList {
  id: string
  title: string
  imageUrl: string | null
  createdAt: string
  updatedAt: string
  items: ApiItem[]
}

export interface ApiItemInput {
  title: string
  store: string
  price: number
  imageUrl?: string | null
  url?: string | null
}

export interface ApiExtractResult {
  title: string
  store: string
  price: number
  imageUrl?: string
  currency?: string
  confidence?: number
  warnings?: string[]
  canonicalUrl?: string
  site?: string
  sourceId?: string
  finalUrl?: string
}

export interface ApiExtractFailure {
  status?: 'blocked' | 'failed' | 'requires_login'
  reason?: string
  error: string
  finalUrl?: string
  requiresManual?: boolean
  warnings?: string[]
}

export type ApiExtractionOutcome =
  | {
      status: 'success'
      product: ApiExtractResult
      finalUrl?: string
    }
  | {
      status: 'requires_login'
      message: string
      finalUrl?: string
      warnings?: string[]
    }
  | {
      status: 'failed'
      message: string
      finalUrl?: string
      warnings?: string[]
    }

export class ApiError extends Error {
  readonly status: number
  readonly payload?: unknown

  constructor(message: string, status: number, payload?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.payload = payload
  }
}