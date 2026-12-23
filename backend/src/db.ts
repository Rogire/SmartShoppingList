import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const schemaSql = readFileSync(
  new URL('../schema.sql', import.meta.url),
  'utf8',
)

export const defaultDatabasePath = process.env.DB_PATH
  ? resolve(process.env.DB_PATH)
  : fileURLToPath(new URL('../../db/SSL.db', import.meta.url))

const memoryDatabases = new Map<string, DatabaseSync>()
const sharedDatabases = new WeakSet<DatabaseSync>()

function tableExists(database: DatabaseSync, table: string): boolean {
  return (
    database
      .prepare(
        `SELECT 1
         FROM sqlite_master
         WHERE type = 'table' AND name = ?`,
      )
      .get(table) !== undefined
  )
}

function ensureExtractedProductColumns(database: DatabaseSync): void {
  if (!tableExists(database, 'extracted_products')) {
    return
  }

  const columns = new Set(
    (
      database.prepare('PRAGMA table_info(extracted_products)').all() as {
        name: string
      }[]
    ).map((column) => column.name),
  )

  if (!columns.has('canonical_url')) {
    database.exec('ALTER TABLE extracted_products ADD COLUMN canonical_url TEXT')
  }
  if (!columns.has('site')) {
    database.exec('ALTER TABLE extracted_products ADD COLUMN site TEXT')
  }
  if (!columns.has('source_id')) {
    database.exec('ALTER TABLE extracted_products ADD COLUMN source_id TEXT')
  }

  database.exec(
    'CREATE INDEX IF NOT EXISTS idx_extracted_products_canonical_url ON extracted_products (canonical_url)',
  )
}

function initializeSchema(database: DatabaseSync): void {
  // Legacy databases may have the table without the newer columns. The schema
  // also creates an index on canonical_url, so the columns must exist first.
  ensureExtractedProductColumns(database)
  database.exec(schemaSql)
  ensureExtractedProductColumns(database)
}

function openMemoryDatabase(): DatabaseSync {
  const existing = memoryDatabases.get(':memory:')
  if (existing) {
    return existing
  }

  const database = new DatabaseSync(':memory:')
  database.exec('PRAGMA foreign_keys = ON')
  database.exec('PRAGMA busy_timeout = 5000')
  initializeSchema(database)
  memoryDatabases.set(':memory:', database)
  sharedDatabases.add(database)
  return database
}

export function openDatabase(dbPath: string = defaultDatabasePath) {
  const resolvedPath =
    dbPath === ':memory:' ? dbPath : resolve(dbPath)

  if (resolvedPath === ':memory:') {
    return openMemoryDatabase()
  }

  mkdirSync(dirname(resolvedPath), { recursive: true })

  const database = new DatabaseSync(resolvedPath)
  database.exec('PRAGMA foreign_keys = ON')
  database.exec('PRAGMA busy_timeout = 5000')
  initializeSchema(database)

  return database
}

function closeDatabase(database: DatabaseSync): void {
  if (!sharedDatabases.has(database)) {
    database.close()
  }
}

interface ListRow {
  id: string
  title: string
  image_url: string | null
  created_at: string
  updated_at: string
}

interface ItemRow {
  id: string
  list_id: string
  title: string
  store: string
  price: number
  currency: string
  image_url: string | null
  url: string | null
  created_at: string
  updated_at: string
}

export interface List {
  id: string
  title: string
  imageUrl: string | null
  createdAt: string
  updatedAt: string
}

export interface Item {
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

function toList(row: ListRow): List {
  return {
    id: row.id,
    title: row.title,
    imageUrl: row.image_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toItem(row: ItemRow): Item {
  return {
    id: row.id,
    listId: row.list_id,
    title: row.title,
    store: row.store,
    price: row.price,
    currency: row.currency,
    imageUrl: row.image_url,
    url: row.url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function getAllLists(dbPath?: string): List[] {
  const database = openDatabase(dbPath)
  const rows = database
    .prepare(
      `SELECT id, title, image_url, created_at, updated_at
       FROM lists
       ORDER BY created_at DESC, rowid DESC`,
    )
    .all() as ListRow[]

  closeDatabase(database)
  return rows.map(toList)
}

export function getList(id: string, dbPath?: string): List | undefined {
  const database = openDatabase(dbPath)
  const row = database
    .prepare(
      `SELECT id, title, image_url, created_at, updated_at
       FROM lists
       WHERE id = ?`,
    )
    .get(id) as ListRow | undefined

  closeDatabase(database)
  return row ? toList(row) : undefined
}

export function createList(
  input: { title: string; imageUrl?: string | null },
  dbPath?: string,
): List {
  const database = openDatabase(dbPath)
  const id = randomUUID()
  const now = new Date().toISOString()

  database
    .prepare(
      `INSERT INTO lists (id, title, image_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(id, input.title, input.imageUrl ?? null, now, now)

  closeDatabase(database)
  return getList(id, dbPath)!
}

export function updateList(
  id: string,
  input: { title?: string; imageUrl?: string | null },
  dbPath?: string,
): List | undefined {
  const existing = getList(id, dbPath)
  if (!existing) {
    return undefined
  }

  const database = openDatabase(dbPath)
  const fields: string[] = []
  const values: unknown[] = []

  if (Object.prototype.hasOwnProperty.call(input, 'title')) {
    fields.push('title = ?')
    values.push(input.title as string)
  }

  if (Object.prototype.hasOwnProperty.call(input, 'imageUrl')) {
    fields.push('image_url = ?')
    values.push(input.imageUrl ?? null)
  }

  if (fields.length === 0) {
    closeDatabase(database)
    return existing
  }

  fields.push('updated_at = ?')
  values.push(new Date().toISOString())
  values.push(id)

  database
    .prepare(`UPDATE lists SET ${fields.join(', ')} WHERE id = ?`)
    .run(...values)

  closeDatabase(database)
  return getList(id, dbPath)
}

export function deleteList(id: string, dbPath?: string): boolean {
  const database = openDatabase(dbPath)
  const result = database.prepare('DELETE FROM lists WHERE id = ?').run(id)
  closeDatabase(database)
  return result.changes > 0
}

export function getItemsByList(listId: string, dbPath?: string): Item[] {
  const database = openDatabase(dbPath)
  const rows = database
    .prepare(
      `SELECT id, list_id, title, store, price, currency, image_url, url,
              created_at, updated_at
       FROM items
       WHERE list_id = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(listId) as ItemRow[]

  closeDatabase(database)
  return rows.map(toItem)
}

export function getItem(id: string, dbPath?: string): Item | undefined {
  const database = openDatabase(dbPath)
  const row = database
    .prepare(
      `SELECT id, list_id, title, store, price, currency, image_url, url,
              created_at, updated_at
       FROM items
       WHERE id = ?`,
    )
    .get(id) as ItemRow | undefined

  closeDatabase(database)
  return row ? toItem(row) : undefined
}

export function createItem(
  input: {
    listId: string
    title: string
    store?: string
    price: number
    currency?: string
    imageUrl?: string | null
    url?: string | null
  },
  dbPath?: string,
): Item {
  if (!getList(input.listId, dbPath)) {
    throw new Error('Lista não encontrada.')
  }

  const database = openDatabase(dbPath)
  const id = randomUUID()
  const now = new Date().toISOString()

  database
    .prepare(
      `INSERT INTO items
        (id, list_id, title, store, price, currency, image_url, url,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.listId,
      input.title,
      input.store ?? 'Loja',
      input.price,
      input.currency ?? 'BRL',
      input.imageUrl ?? null,
      input.url ?? null,
      now,
      now,
    )

  closeDatabase(database)
  return getItem(id, dbPath)!
}

export function updateItem(
  id: string,
  input: Partial<Omit<Item, 'id' | 'listId' | 'createdAt' | 'updatedAt'>>,
  dbPath?: string,
): Item | undefined {
  const existing = getItem(id, dbPath)
  if (!existing) {
    return undefined
  }

  const database = openDatabase(dbPath)
  const fields: string[] = []
  const values: unknown[] = []

  if (Object.prototype.hasOwnProperty.call(input, 'title')) {
    fields.push('title = ?')
    values.push(input.title as string)
  }

  if (Object.prototype.hasOwnProperty.call(input, 'store')) {
    fields.push('store = ?')
    values.push(input.store ?? 'Loja')
  }

  if (Object.prototype.hasOwnProperty.call(input, 'price')) {
    fields.push('price = ?')
    values.push(input.price as number)
  }

  if (Object.prototype.hasOwnProperty.call(input, 'currency')) {
    fields.push('currency = ?')
    values.push(input.currency as string)
  }

  if (Object.prototype.hasOwnProperty.call(input, 'imageUrl')) {
    fields.push('image_url = ?')
    values.push(input.imageUrl ?? null)
  }

  if (Object.prototype.hasOwnProperty.call(input, 'url')) {
    fields.push('url = ?')
    values.push(input.url ?? null)
  }

  if (fields.length === 0) {
    closeDatabase(database)
    return existing
  }

  fields.push('updated_at = ?')
  values.push(new Date().toISOString())
  values.push(id)

  database
    .prepare(`UPDATE items SET ${fields.join(', ')} WHERE id = ?`)
    .run(...values)

  closeDatabase(database)
  return getItem(id, dbPath)
}

export function deleteItem(id: string, dbPath?: string): boolean {
  const database = openDatabase(dbPath)
  const result = database.prepare('DELETE FROM items WHERE id = ?').run(id)
  closeDatabase(database)
  return result.changes > 0
}

export interface ExtractionLogInput {
  url: string
  result?: string | null
  source?: string | null
  confidence?: number | null
  status: 'success' | 'error'
  error?: string | null
}

export function logExtraction(
  input: ExtractionLogInput,
  dbPath?: string,
): void {
  const database = openDatabase(dbPath)
  const result =
    input.result === undefined || input.result === null
      ? null
      : typeof input.result === 'string'
        ? input.result
        : JSON.stringify(input.result)

  database
    .prepare(
      `INSERT INTO extractions
        (url, result, source, confidence, status, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.url,
      result,
      input.source ?? null,
      input.confidence ?? null,
      input.status,
      input.error ?? null,
      new Date().toISOString(),
    )
  closeDatabase(database)
}