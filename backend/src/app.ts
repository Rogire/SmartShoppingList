import cors from 'cors'
import express, { type Express, type Request, type Response } from 'express'

import {
  createItem,
  createList,
  deleteItem,
  deleteList,
  getAllLists,
  getItem,
  getItemsByList,
  getList,
  logExtraction,
  openDatabase,
  updateItem,
  updateList,
} from './db.ts'
import { canonicalizeUrl } from './canonical.ts'
import {
  type ExtractedProduct,
  type ExtractionResult,
} from './extract.ts'
import { createAuthenticatedExtractor } from './browser.ts'
import { parsePrice } from './price.ts'
import { safeHttpUrl } from './url.ts'

export interface AppOptions {
  dbPath?: string
  extract?: ExtractionAdapter
}

export type ExtractionAdapter = (
  url: string,
) => Promise<ExtractionResult | ExtractedProduct | null>

function normalizeExtractionResult(
  result: ExtractionResult | ExtractedProduct | null,
): ExtractionResult {
  if (!result) {
    return {
      status: 'failed',
      product: null,
      reason: 'no_price',
      message: 'Não foi possível extrair o produto da URL informada.',
      warnings: [],
    }
  }

  if ('status' in result && 'product' in result) {
    return result
  }

  return {
    status: 'success',
    product: result,
    warnings: result.warnings,
  }
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function badRequest(response: Response, message: string): void {
  response.status(400).json({ error: message })
}

function notFound(response: Response, message: string): void {
  response.status(404).json({ error: message })
}

function normalizeCurrency(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  const currency = value.trim().toUpperCase()
  return /^[A-Z]{3}$/.test(currency) ? currency : undefined
}

function parsePriceInput(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null
  }

  if (typeof value === 'string') {
    const parsed = parsePrice(value, 'BRL')
    return parsed !== null && parsed > 0 ? parsed : null
  }

  return null
}

function readText(
  record: Record<string, unknown>,
  key: string,
  { required, maxLength }: { required?: boolean; maxLength?: number } = {},
): string | undefined {
  const value = record[key]

  if (value === undefined || value === null) {
    return required ? undefined : undefined
  }

  if (typeof value !== 'string') {
    return undefined
  }

  const text = value.trim()

  if (!text) {
    return required ? undefined : undefined
  }

  if (maxLength !== undefined && text.length > maxLength) {
    return undefined
  }

  return text
}

function readOptionalUrlResult(
  record: Record<string, unknown>,
  key: string,
): { ok: true; present: boolean; value?: string } | { ok: false; error: string } {
  if (!Object.prototype.hasOwnProperty.call(record, key)) {
    return { ok: true, present: false }
  }

  const value = record[key]

  if (value === null || value === '') {
    return { ok: true, present: true, value: undefined }
  }

  if (typeof value !== 'string') {
    return { ok: false, error: `URL ${key} inválida.` }
  }

  const safe = safeHttpUrl(value.trim())
  if (!safe) {
    return { ok: false, error: `URL ${key} inválida.` }
  }

  return { ok: true, present: true, value: safe.toString() }
}

function parseListBody(
  body: unknown,
  { partial }: { partial: boolean },
): Parsed<{ title?: string; imageUrl?: string | null }> {
  if (!isRecord(body)) {
    return { ok: false, error: 'Corpo inválido.' }
  }

  const value: { title?: string; imageUrl?: string | null } = {}

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'title')) {
    const title = readText(body, 'title', { required: true, maxLength: 200 })
    if (!title) {
      return { ok: false, error: 'Informe um título de lista (até 200 caracteres).' }
    }
    value.title = title
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'imageUrl')) {
    const imageUrl = readOptionalUrlResult(body, 'imageUrl')
    if (!imageUrl.ok) {
      return { ok: false, error: imageUrl.error }
    }
    if (imageUrl.present) {
      value.imageUrl = imageUrl.value ?? null
    }
  }

  return { ok: true, value }
}

function parseItemBody(
  body: unknown,
  {
    partial,
    listId,
  }: { partial: boolean; listId?: string },
): Parsed<{
  listId?: string
  title?: string
  store?: string
  price?: number
  currency?: string
  imageUrl?: string | null
  url?: string | null
}> {
  if (!isRecord(body)) {
    return { ok: false, error: 'Corpo inválido.' }
  }

  const value: {
    listId?: string
    title?: string
    store?: string
    price?: number
    currency?: string
    imageUrl?: string | null
    url?: string
  } = {}

  if (!partial) {
    const itemListId =
      listId ??
      (typeof body.listId === 'string' && body.listId.trim()
        ? body.listId.trim()
        : undefined)

    if (!itemListId) {
      return { ok: false, error: 'Informe a lista do item.' }
    }
    value.listId = itemListId

    const title = readText(body, 'title', { required: true, maxLength: 200 })
    if (!title) {
      return { ok: false, error: 'Informe o título do item.' }
    }
    value.title = title

    const price = parsePriceInput(body.price)
    if (price === null) {
      return { ok: false, error: 'Informe um preço válido.' }
    }
    value.price = price
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'title')) {
    const title = readText(body, 'title', { required: true, maxLength: 200 })
    if (!title) {
      return { ok: false, error: 'Informe o título do item.' }
    }
    value.title = title
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'store')) {
    if (
      Object.prototype.hasOwnProperty.call(body, 'store') &&
      (body.store === null ||
        body.store === undefined ||
        typeof body.store !== 'string' ||
        !body.store.trim())
    ) {
      return { ok: false, error: 'Informe a loja do item.' }
    }
    const store = readText(body, 'store', { maxLength: 200 }) ?? 'Loja'
    value.store = store
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'price')) {
    const price = parsePriceInput(body.price)
    if (price === null) {
      return { ok: false, error: 'Informe um preço válido.' }
    }
    value.price = price
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'currency')) {
    if (partial && Object.prototype.hasOwnProperty.call(body, 'currency')) {
      if (
        body.currency === null ||
        body.currency === undefined ||
        typeof body.currency !== 'string' ||
        !body.currency.trim()
      ) {
        return { ok: false, error: 'Moeda inválida.' }
      }
    }
    const currency = normalizeCurrency(
      partial ? body.currency : (body.currency ?? 'BRL'),
    )
    if (!currency) {
      return { ok: false, error: 'Moeda inválida.' }
    }
    value.currency = currency
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'imageUrl')) {
    const imageUrl = readOptionalUrlResult(body, 'imageUrl')
    if (!imageUrl.ok) {
      return { ok: false, error: imageUrl.error }
    }
    if (imageUrl.present) {
      value.imageUrl = imageUrl.value ?? null
    }
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'url')) {
    const url = readOptionalUrlResult(body, 'url')
    if (!url.ok) {
      return { ok: false, error: url.error }
    }
    if (url.present) {
      value.url = url.value ?? null
    }
  }

  return { ok: true, value }
}

export function createApp(options: AppOptions = {}): Express {
  const dbPath = options.dbPath
  const database = openDatabase(dbPath)
  const extract = options.extract ?? createAuthenticatedExtractor()
  const app = express()

  app.use(cors())
  app.use(express.json({ limit: '256kb' }))

  app.get('/health', (_request, response) => {
    response.json({ status: 'ok' })
  })

  app.post('/api/extract', async (request, response) => {
    const body = request.body as { url?: unknown } | undefined
    const rawUrl = body?.url

    if (typeof rawUrl !== 'string') {
      badRequest(response, 'Informe uma URL válida.')
      return
    }

    const safe = safeHttpUrl(rawUrl)
    if (!safe) {
      response.status(422).json({
        error: 'URL inválida ou não permitida.',
        url: rawUrl,
      })
      return
    }

    try {
          const normalized = normalizeExtractionResult(await extract(safe.href))

          if (!normalized.product) {
            logExtraction(
              {
                url: safe.href,
                status: 'error',
                error: normalized.message ?? 'Não foi possível extrair o produto.',
              },
              dbPath,
            )

            response.status(422).json({
              error: normalized.message ?? 'Não foi possível extrair o produto da URL informada.',
              url: safe.href,
              status: normalized.status,
              reason: normalized.reason,
              finalUrl: normalized.finalUrl,
              canonicalUrl: normalized.canonicalUrl,
              site: normalized.site,
              requiresManual: true,
              warnings: normalized.warnings,
            })
            return
          }

          const product = normalized.product
          const canonical = canonicalizeUrl(product.canonicalUrl ?? safe.href)
          const site = product.site ?? normalized.site ?? canonical.site
          const sourceId = canonical.sourceId
          const warnings = JSON.stringify(product.warnings ?? [])
          const currency = product.currency ?? 'BRL'
          const store = product.store ?? 'Loja'
          const source = product.source ?? 'unknown'
          const confidence = product.confidence ?? 0.5
          const existing = database
            .prepare(
              'SELECT id FROM extracted_products WHERE canonical_url = ? OR url = ?',
            )
            .get(canonical.url, safe.href)

          if (existing) {
            database
              .prepare(
                `UPDATE extracted_products
                 SET title = ?, store = ?, price = ?, currency = ?,
                     image_url = ?, canonical_url = ?, site = ?, source_id = ?,
                     source = ?, confidence = ?, warnings = ?,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?`,
              )
              .run(
                product.title,
                store,
                product.price,
                currency,
                product.imageUrl ?? null,
                canonical.url,
                site ?? null,
                sourceId,
                source,
                confidence,
                warnings,
                (existing as { id: number }).id,
              )
          } else {
            database
              .prepare(
                `INSERT INTO extracted_products
                  (title, store, price, currency, image_url, url, canonical_url,
                   site, source_id, source, confidence, warnings)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              )
              .run(
                product.title,
                store,
                product.price,
                currency,
                product.imageUrl ?? null,
                safe.href,
                canonical.url,
                site ?? null,
                sourceId,
                source,
                confidence,
                warnings,
              )
          }

          logExtraction({
            url: safe.href,
            result: JSON.stringify({
              ...product,
              url: safe.href,
              finalUrl: product.finalUrl ?? safe.href,
              canonicalUrl: canonical.url,
              site,
              sourceId,
            }),
            source,
            confidence,
            status: 'success',
          },
          dbPath,
          )

          response.status(existing ? 200 : 201).json({
            ...product,
            url: safe.href,
            finalUrl: product.finalUrl ?? safe.href,
            canonicalUrl: canonical.url,
            site,
            sourceId,
            status: 'success',
            requiresManual: false,
            warnings: product.warnings ?? [],
          })
        } catch (error) {
          console.error('Failed to extract product', error)
          response.status(500).json({ error: 'Erro interno ao extrair o produto.' })
        }
  })

  app.get('/api/lists', (request, response) => {
    const includeItems = request.query.include === 'items'
    const lists = getAllLists(dbPath)

    if (!includeItems) {
      response.json(lists)
      return
    }

    response.json(
      lists.map((list) => ({
        ...list,
        items: getItemsByList(list.id, dbPath),
      })),
    )
  })

  app.post('/api/lists', (request, response) => {
    const parsed = parseListBody(request.body, { partial: false })

    if (!parsed.ok) {
      badRequest(response, parsed.error)
      return
    }

    const list = createList({
      title: parsed.value.title!,
      imageUrl: parsed.value.imageUrl ?? null,
    }, dbPath)
    response.status(201).json({ ...list, items: [] })
  })

  app.get('/api/lists/:id', (request, response) => {
    const list = getList(request.params.id, dbPath)

    if (!list) {
      notFound(response, 'Lista não encontrada.')
      return
    }

    response.json({ ...list, items: getItemsByList(list.id, dbPath) })
  })

  app.get('/api/lists/:listId/items', (request, response) => {
    const list = getList(request.params.listId, dbPath)

    if (!list) {
      notFound(response, 'Lista não encontrada.')
      return
    }

    response.json(getItemsByList(list.id, dbPath))
  })

  app.patch('/api/lists/:id', (request, response) => {
    const parsed = parseListBody(request.body, { partial: true })

    if (!parsed.ok) {
      badRequest(response, parsed.error)
      return
    }

    if (parsed.value.title === undefined && parsed.value.imageUrl === undefined) {
      badRequest(response, 'Nenhum campo para atualizar.')
      return
    }

    const list = updateList(
      request.params.id,
      parsed.value as {
        title?: string
        imageUrl?: string | null
      },
      dbPath,
    )

    if (!list) {
      notFound(response, 'Lista não encontrada.')
      return
    }

    response.json({ ...list, items: getItemsByList(list.id, dbPath) })
  })

  app.delete('/api/lists/:id', (request, response) => {
    if (!deleteList(request.params.id, dbPath)) {
      notFound(response, 'Lista não encontrada.')
      return
    }

    response.status(204).end()
  })

  app.post('/api/lists/:listId/items', (request, response) => {
    const parsed = parseItemBody(request.body, {
      partial: false,
      listId: request.params.listId,
    })

    if (!parsed.ok) {
      badRequest(response, parsed.error)
      return
    }

    if (!getList(parsed.value.listId!, dbPath)) {
      notFound(response, 'Lista não encontrada.')
      return
    }

    try {
      const item = createItem({
        listId: parsed.value.listId!,
        title: parsed.value.title!,
        store: parsed.value.store ?? 'Loja',
        price: parsed.value.price!,
        currency: parsed.value.currency ?? 'BRL',
        imageUrl: parsed.value.imageUrl ?? null,
        url: parsed.value.url ?? null,
      }, dbPath)
      response.status(201).json(item)
    } catch {
      notFound(response, 'Lista não encontrada.')
    }
  })

  app.get('/api/items/:id', (request, response) => {
    const item = getItem(request.params.id, dbPath)

    if (!item) {
      notFound(response, 'Item não encontrado.')
      return
    }

    response.json(item)
  })

  app.patch('/api/items/:id', (request, response) => {
    const parsed = parseItemBody(request.body, { partial: true })

    if (!parsed.ok) {
      badRequest(response, parsed.error)
      return
    }

    if (
      parsed.value.title === undefined &&
      parsed.value.store === undefined &&
      parsed.value.price === undefined &&
      parsed.value.currency === undefined &&
      parsed.value.imageUrl === undefined &&
      parsed.value.url === undefined
    ) {
      badRequest(response, 'Nenhum campo para atualizar.')
      return
    }

    const changes: Partial<{
      title: string
      store: string
      price: number
      currency: string
      imageUrl: string | null
      url: string | null
    }> = {}

    if (parsed.value.title !== undefined) {
      changes.title = parsed.value.title
    }
    if (parsed.value.store !== undefined) {
      changes.store = parsed.value.store
    }
    if (parsed.value.price !== undefined) {
      changes.price = parsed.value.price
    }
    if (parsed.value.currency !== undefined) {
      changes.currency = parsed.value.currency
    }
    if (parsed.value.imageUrl !== undefined) {
      changes.imageUrl = parsed.value.imageUrl
    }
    if (parsed.value.url !== undefined) {
      changes.url = parsed.value.url
    }

    const item = updateItem(request.params.id, changes, dbPath)

    if (!item) {
      notFound(response, 'Item não encontrado.')
      return
    }

    response.json(item)
  })

  app.delete('/api/items/:id', (request, response) => {
    if (!deleteItem(request.params.id, dbPath)) {
      notFound(response, 'Item não encontrado.')
      return
    }

    response.status(204).end()
  })

  app.use(
    (
      error: Error & { type?: string; status?: number },
      _request: Request,
      response: Response,
      _next: express.NextFunction,
    ) => {
      if (error.type === 'entity.parse.failed') {
        response.status(400).json({ error: 'JSON inválido.' })
        return
      }

      console.error(error)
      response.status(500).json({ error: 'Erro interno.' })
    },
  )

  return app
}