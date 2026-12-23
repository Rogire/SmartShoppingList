import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { test } from 'node:test'

import { createApp } from '../src/app.ts'

test('lists and items endpoints create, update and delete records', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'smart-shopping-lists-'))
  const app = createApp({
    dbPath: join(directory, 'test.db'),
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
    body: JSON.stringify({ title: 'Compras do mês' }),
  })
  assert.equal(createListResponse.status, 201)

  const list = (await createListResponse.json()) as {
    id: string
    title: string
    items: unknown[]
  }
  assert.equal((await (await fetch(`${base}/api/lists`)).json()).length, 1)
  assert.equal(list.title, 'Compras do mês')
  assert.deepEqual(list.items, [])

  const createItemResponse = await fetch(
    `${base}/api/lists/${list.id}/items`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Pão', price: 'R$ 8,50', currency: 'BRL' }),
    },
  )
  assert.equal(createItemResponse.status, 201)

  const item = (await createItemResponse.json()) as {
    id: string
    price: number
    listId: string
  }
  assert.equal(item.listId, list.id)
  assert.equal(item.price, 8.5)

  const listItemsResponse = await fetch(`${base}/api/lists/${list.id}/items`)
  assert.equal(listItemsResponse.status, 200)
  const listItems = (await listItemsResponse.json()) as {
    id: string
    title: string
    price: number
  }[]
  assert.equal(listItems.length, 1)
  assert.equal(listItems[0]?.id, item.id)
  assert.equal(listItems[0]?.title, 'Pão')
  assert.equal(listItems[0]?.price, 8.5)

  const updateListResponse = await fetch(`${base}/api/lists/${list.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Compras atualizadas', imageUrl: null }),
  })
  assert.equal(updateListResponse.status, 200)

  const updatedList = (await updateListResponse.json()) as {
    title: string
    imageUrl: null
    items: unknown[]
  }
  assert.equal(updatedList.title, 'Compras atualizadas')
  assert.equal(updatedList.imageUrl, null)

  const patchListImageOnlyResponse = await fetch(
    `${base}/api/lists/${list.id}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageUrl: null }),
    },
  )
  assert.equal(patchListImageOnlyResponse.status, 200)
  const listWithImageOnly = (await patchListImageOnlyResponse.json()) as {
    title: string
    imageUrl: null
  }
  assert.equal(listWithImageOnly.title, 'Compras atualizadas')
  assert.equal(listWithImageOnly.imageUrl, null)

  const patchListTitleOnlyResponse = await fetch(
    `${base}/api/lists/${list.id}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Só título' }),
    },
  )
  assert.equal(patchListTitleOnlyResponse.status, 200)
  const listWithTitleOnly = (await patchListTitleOnlyResponse.json()) as {
    title: string
    imageUrl: null
  }
  assert.equal(listWithTitleOnly.title, 'Só título')
  assert.equal(listWithTitleOnly.imageUrl, null)

  const updateItemResponse = await fetch(`${base}/api/items/${item.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ price: 12.5 }),
  })
  assert.equal(updateItemResponse.status, 200)

  const updatedItem = (await updateItemResponse.json()) as {
    price: number
  }
  assert.equal(updatedItem.price, 12.5)

  const updatedItemResponse = await fetch(`${base}/api/items/${item.id}`)
  assert.equal(updatedItemResponse.status, 200)
  const updatedItemFull = (await updatedItemResponse.json()) as {
    id: string
    listId: string
    title: string
    store: string
    price: number
  }
  assert.equal(updatedItemFull.id, item.id)
  assert.equal(updatedItemFull.listId, list.id)
  assert.equal(updatedItemFull.title, 'Pão')
  assert.equal(updatedItemFull.store, 'Loja')
  assert.equal(updatedItemFull.price, 12.5)

  const updatedListItemsResponse = await fetch(`${base}/api/lists/${list.id}/items`)
  assert.equal(updatedListItemsResponse.status, 200)
  const updatedListItems = (await updatedListItemsResponse.json()) as {
    price: number
  }[]
  assert.equal(updatedListItems.length, 1)
  assert.equal(updatedListItems[0]?.price, 12.5)

  const patchItemImagesOnlyResponse = await fetch(
    `${base}/api/items/${item.id}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageUrl: null, url: null }),
    },
  )
  assert.equal(patchItemImagesOnlyResponse.status, 200)
  const itemWithImagesOnly = (await patchItemImagesOnlyResponse.json()) as {
    price: number
    imageUrl: null
    url: null
  }
  assert.equal(itemWithImagesOnly.price, 12.5)
  assert.equal(itemWithImagesOnly.imageUrl, null)
  assert.equal(itemWithImagesOnly.url, null)

  const deleteItemResponse = await fetch(`${base}/api/items/${item.id}`, {
    method: 'DELETE',
  })
  assert.equal(deleteItemResponse.status, 204)

  const cascadeListResponse = await fetch(`${base}/api/lists`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Lista para cascata' }),
  })
  assert.equal(cascadeListResponse.status, 201)
  const cascadeList = (await cascadeListResponse.json()) as { id: string }

  const cascadeItemResponse = await fetch(
    `${base}/api/lists/${cascadeList.id}/items`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Item da cascata', price: 1 }),
    },
  )
  assert.equal(cascadeItemResponse.status, 201)
  const cascadeItem = (await cascadeItemResponse.json()) as { id: string }

  assert.equal(
    (await fetch(`${base}/api/lists/${cascadeList.id}`, { method: 'DELETE' }))
      .status,
    204,
  )
  assert.equal((await fetch(`${base}/api/items/${cascadeItem.id}`)).status, 404)

  assert.equal(
    (await fetch(`${base}/api/lists/${list.id}`, { method: 'DELETE' })).status,
    204,
  )

  const missingListResponse = await fetch(`${base}/api/lists/${list.id}`)
  assert.equal(missingListResponse.status, 404)
})