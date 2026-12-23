import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import test from 'node:test'

import { createApp } from '../src/app.ts'
import { openDatabase } from '../src/db.ts'

test('createApp serves health and persists extracted products', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'smart-shop-list-api-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))

  const dbPath = join(directory, 'SSL.db')
  const app = createApp({
    dbPath,
    extract: async () => ({
      title: 'Cafeteira API',
      store: 'Loja Exemplo',
      price: 1299,
      currency: 'BRL',
      imageUrl: 'https://loja.exemplo/foto.jpg',
      source: 'json-ld',
      confidence: 0.9,
      warnings: [],
    }),
  })

  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      }),
  )

  const address = server.address()
  assert.equal(typeof address, 'object')
  if (!address || typeof address === 'string') {
    throw new Error('Server did not bind to a TCP port')
  }

  const health = await fetch(`http://127.0.0.1:${address.port}/health`)
  assert.equal(health.status, 200)
  assert.equal((await health.json()).status, 'ok')

  const response = await fetch(
    `http://127.0.0.1:${address.port}/api/extract`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://loja.exemplo/produto/123' }),
    },
  )

  assert.equal(response.status, 201)
  const data = await response.json()
  assert.equal(data.title, 'Cafeteira API')
  assert.equal(data.price, 1299)
  assert.equal(data.store, 'Loja Exemplo')

  const database = openDatabase(dbPath)
  t.after(() => database.close())
  const saved = database
    .prepare(
      'SELECT title, price, url FROM extracted_products WHERE url = ?',
    )
    .get('https://loja.exemplo/produto/123')

  assert.equal(saved?.title, 'Cafeteira API')
  assert.equal(saved?.price, 1299)
})

test('createApp rejects invalid and unsafe URLs without extracting', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'smart-shop-list-api-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))

  let extracted = 0
  const app = createApp({
    dbPath: join(directory, 'SSL.db'),
    extract: async () => {
      extracted += 1
      return null
    },
  })

  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      }),
  )

  const address = server.address()
  assert.equal(typeof address, 'object')
  if (!address || typeof address === 'string') {
    throw new Error('Server did not bind to a TCP port')
  }

  const post = (body: unknown) =>
    fetch(`http://127.0.0.1:${address.port}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

  assert.equal((await post({ url: 42 })).status, 400)

  const unsafe = await post({ url: 'http://localhost:3001/api/extract' })
  assert.equal(unsafe.status, 422)
  assert.equal(extracted, 0)
})