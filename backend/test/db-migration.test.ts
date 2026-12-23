import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'

import { openDatabase } from '../src/db.ts'

const legacySchema = `
CREATE TABLE extracted_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  store TEXT NOT NULL DEFAULT 'Loja',
  price REAL NOT NULL CHECK (price >= 0),
  currency TEXT NOT NULL DEFAULT 'BRL',
  image_url TEXT,
  url TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.5,
  warnings TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_extracted_products_created_at
  ON extracted_products (created_at DESC);

CREATE TABLE lists (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  image_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_lists_title ON lists (title);

CREATE TABLE items (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  store TEXT NOT NULL DEFAULT 'Loja',
  price REAL NOT NULL CHECK (price >= 0),
  currency TEXT NOT NULL DEFAULT 'BRL',
  image_url TEXT,
  url TEXT UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_items_list_id ON items (list_id);

CREATE TABLE extractions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL,
  result TEXT,
  source TEXT,
  confidence REAL,
  status TEXT NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_extractions_created_at ON extractions (created_at DESC);
`

test('openDatabase migrates legacy extracted_products tables', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'smartshoppinglist-db-'))
  const dbPath = join(directory, 'legacy.db')
  t.after(() => rm(directory, { recursive: true, force: true }))

  const legacy = new DatabaseSync(dbPath)
  legacy.exec(legacySchema)
  legacy
    .prepare(
      `INSERT INTO extracted_products
        (title, store, price, currency, image_url, url, source,
         confidence, warnings)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'Produto antigo',
      'Loja antiga',
      10,
      'BRL',
      null,
      'https://example.com/antigo',
      'unknown',
      0.5,
      '[]',
    )
  legacy.close()

  const database = openDatabase(dbPath)
  t.after(() => database.close())

  const columns = database
    .prepare('PRAGMA table_info(extracted_products)')
    .all() as { name: string }[]

  assert.ok(columns.some((column) => column.name === 'canonical_url'))
  assert.ok(columns.some((column) => column.name === 'site'))
  assert.ok(columns.some((column) => column.name === 'source_id'))

  const index = database
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'index' AND name = 'idx_extracted_products_canonical_url'`,
    )
    .get()

  assert.ok(index, 'canonical URL index should exist after migration')

  const row = database
    .prepare(
      'SELECT title, canonical_url FROM extracted_products WHERE url = ?',
    )
    .get('https://example.com/antigo') as
    | { title: string; canonical_url: string | null }
    | undefined

  assert.equal(row?.title, 'Produto antigo')
  assert.equal(row?.canonical_url, null)
})