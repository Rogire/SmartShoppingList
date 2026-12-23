import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { openDatabase } from '../src/db.ts'

test('openDatabase creates the extraction schema and persists rows', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'smart-shop-list-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))

  const database = openDatabase(join(directory, 'SSL.db'))
  t.after(() => database.close())

  const table = database
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'extracted_products'",
    )
    .get()

  assert.ok(table)

  const inserted = database
    .prepare(
      `INSERT INTO extracted_products
        (title, store, price, currency, url, source, confidence)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'Cafeteira Teste',
      'Marca Teste',
      1299,
      'BRL',
      'https://loja.exemplo/produto/123',
      'json-ld',
      0.9,
    )

  assert.equal(inserted.changes, 1)

  const saved = database
    .prepare('SELECT title, price FROM extracted_products WHERE id = ?')
    .get(inserted.lastInsertRowid)

  assert.equal(saved?.title, 'Cafeteira Teste')
  assert.equal(saved?.price, 1299)
})