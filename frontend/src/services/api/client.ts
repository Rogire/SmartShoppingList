import {
  ApiError,
  type ApiExtractFailure,
  type ApiExtractionOutcome,
  type ApiExtractResult,
  type ApiItem,
  type ApiList,
  type ApiItemInput,
} from './types'

const BASE_URL =
  (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3001'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  })

  const text = await response.text()
  const payload = text ? safeJsonParse(text) : null

  if (!response.ok) {
    throw new ApiError(
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : `Requisição falhou (${response.status}).`,
      response.status,
      payload ?? undefined,
    )
  }

  return payload as T
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

export const apiLists = {
  async list(includeItems = false): Promise<ApiList[]> {
    return request<ApiList[]>(`/api/lists${includeItems ? '?include=items' : ''}`)
  },

  async create(title: string): Promise<ApiList> {
    return request<ApiList>('/api/lists', {
      method: 'POST',
      body: JSON.stringify({ title }),
    })
  },

  async remove(id: string): Promise<void> {
    await request<void>(`/api/lists/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },
}

export const apiItems = {
  async add(listId: string, input: ApiItemInput): Promise<ApiItem> {
    return request<ApiItem>(`/api/lists/${encodeURIComponent(listId)}/items`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },

  async remove(listId: string, itemId: string): Promise<void> {
    await request<void>(
      `/api/lists/${encodeURIComponent(listId)}/items/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' },
    )
  },
}

export async function extractProduct(
  url: string,
): Promise<ApiExtractResult | null> {
  try {
    return await request<ApiExtractResult>('/api/extract', {
      method: 'POST',
      body: JSON.stringify({ url }),
    })
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) return null
    throw error
  }
}

export async function extractProductOutcome(
  url: string,
): Promise<ApiExtractionOutcome> {
  try {
    const data = await request<ApiExtractResult | ApiExtractFailure>(
      '/api/extract',
      {
        method: 'POST',
        body: JSON.stringify({ url }),
      },
    )

    if (data && 'title' in data && 'price' in data) {
      return {
        status: 'success',
        product: data,
        finalUrl: data.finalUrl,
      }
    }

    if (data?.status === 'requires_login' || data?.reason === 'login_required') {
      return {
        status: 'requires_login',
        message: data.error,
        finalUrl: data.finalUrl,
        warnings: data.warnings,
      }
    }

    return {
      status: 'failed',
      message: data?.error ?? 'Não foi possível extrair o produto da URL.',
      finalUrl: data?.finalUrl,
      warnings: data?.warnings,
    }
  } catch (error) {
    if (error instanceof ApiError) {
      const payload = error.payload as ApiExtractFailure | undefined

      if (
        payload?.status === 'requires_login' ||
        payload?.reason === 'login_required'
      ) {
        return {
          status: 'requires_login',
          message: payload.error,
          finalUrl: payload.finalUrl,
          warnings: payload.warnings,
        }
      }

      return {
        status: 'failed',
        message: error.message,
        finalUrl: payload?.finalUrl,
        warnings: payload?.warnings,
      }
    }

    return {
      status: 'failed',
      message: 'Não foi possível comunicar com o servidor.',
    }
  }
}