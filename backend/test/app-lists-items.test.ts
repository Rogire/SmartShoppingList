import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { test } from 'node:test'

import { createApp } from '../src/app.ts'

test('GET /api/lists includes items only when explicitly requested', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'smart-shopping-lists-items-'))
  const app = createApp({
    dbPath: ':memory:',
    extract: async () => null,
  })

  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const base = `http://127.0.0.1:${address.port}`

  t.after(() => {
    server.close()
    rmSync(directory, { recursive: true, force: true })
  })

  const createListResponse = await fetch(`${base}/api/lists`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Lista com itens' }),
  })
  assert.equal(createListResponse.status, 201)
  const list = (await createListResponse.json()) as { id: string }

  const createItemResponse = await fetch(`${base}/api/lists/${list.id}/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Pão', price: 'R$ 8,50' }),
  })
  assert.equal(createItemResponse.status, 201)

  const defaultResponse = await fetch(`${base}/api/lists`)
  assert.equal(defaultResponse.status, 200)
  const defaultLists = (await defaultResponse.json()) as Array<{
    id: string
    items?: unknown
  }>
  assert.equal(defaultLists.length, 1)
  assert.equal(defaultLists[0]?.id, list.id)
  assert.equal(defaultLists[0]?.items, undefined)

  const hydratedResponse = await fetch(`${base}/api/lists?include=items`)
  assert.equal(hydratedResponse.status, 200)
  const hydratedLists = (await hydratedResponse.json()) as Array<{
    id: string
    items: Array<{ id: string; title: string; price: number }>
  }>
  assert.equal(hydratedLists.length, 1)
  assert.equal(hydratedLists[0]?.items.length, 1)
  assert.equal(hydratedLists[0]?.items[0]?.title, 'Pão')
  assert.equal(hydratedLists[0]?.items[0]?.price, 8.5)
})