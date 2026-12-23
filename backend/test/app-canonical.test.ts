import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import test from 'node:test'

import { createApp } from '../src/app.ts'
import { openDatabase } from '../src/db.ts'

async function withServer(
  extract: Parameters<typeof createApp>[0]['extract'],
  callback: (baseUrl: string, dbPath: string) => Promise<void>,
) {
  const directory = mkdtempSync(join(tmpdir(), 'smart-shop-list-api-'))
  const dbPath = join(directory, 'SSL.db')
  const app = createApp({ dbPath, extract })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')

  try {
    const address = server.address()
    assert.equal(typeof address, 'object')
    if (!address || typeof address === 'string') {
      throw new Error('Server did not bind to a TCP port')
    }

    await callback(`http://127.0.0.1:${address.port}`, dbPath)
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
    rmSync(directory, { recursive: true, force: true })
  }
}

function extract(body: Record<string, unknown>, baseUrl: string) {
  return fetch(`${baseUrl}/api/extract`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

test('createApp deduplicates canonical URLs and stores marketplace metadata', async () => {
  await withServer(
    async () => ({
      title: 'Fone Teste',
      store: 'Amazon',
      price: 2173.46,
      currency: 'BRL',
      imageUrl: 'https://m.media-amazon.com/images/fone.jpg',
      source: 'amazon',
      confidence: 0.9,
      warnings: [],
      canonicalUrl: 'https://www.amazon.com.br/dp/B013W9NES0',
      site: 'amazon',
    }),
    async (baseUrl, dbPath) => {
      const first = await extract(
        { url: 'https://www.amazon.com.br/dp/B013W9NES0?th=1' },
        baseUrl,
      )
      assert.equal(first.status, 201)
      const firstBody = await first.json()
      assert.equal(firstBody.canonicalUrl, 'https://www.amazon.com.br/dp/B013W9NES0')
      assert.equal(firstBody.site, 'amazon')

      const second = await extract(
        { url: 'https://www.amazon.com.br/dp/B013W9NES0?gclid=abc' },
        baseUrl,
      )
      assert.equal(second.status, 200)
      assert.equal((await second.json()).canonicalUrl,
        'https://www.amazon.com.br/dp/B013W9NES0')

      const database = openDatabase(dbPath)
      const rows = database
        .prepare('SELECT COUNT(*) AS count FROM extracted_products')
        .get() as { count: number }

      assert.equal(rows.count, 1)
      database.close()
    },
  )
})

test('createApp returns a structured blocked result and keeps manual fallback available', async () => {
  await withServer(
    async () => ({
      status: 'blocked',
      product: null,
      reason: 'blocked',
      message: 'A página bloqueou a leitura automática.',
      finalUrl: 'https://www.shopee.com.br/blocked',
      warnings: ['Navegador também retornou bloqueio.'],
    }),
    async (baseUrl) => {
      const response = await extract(
        { url: 'https://www.shopee.com.br/product.123.456' },
        baseUrl,
      )

      assert.equal(response.status, 422)
      const body = await response.json()
      assert.equal(body.status, 'blocked')
      assert.equal(body.reason, 'blocked')
      assert.equal(body.requiresManual, true)
      assert.match(body.error, /bloqueou/i)
    },
  )
})

test('createApp maps requires_login to a structured manual fallback', async () => {
  const verificationUrl =
    'https://www.mercadolivre.com.br/gz/account-verification?go=%2Fp%2FMLB1'

  await withServer(
    async () => ({
      status: 'requires_login',
      product: null,
      reason: 'login_required',
      message: 'Faça login na plataforma para continuar.',
      finalUrl: verificationUrl,
      warnings: ['Página estática é de verificação/login.'],
    }),
    async (baseUrl) => {
      const response = await extract(
        { url: 'https://www.mercadolivre.com.br/p/MLB1' },
        baseUrl,
      )

      assert.equal(response.status, 422)
      const body = await response.json()
      assert.equal(body.status, 'requires_login')
      assert.equal(body.reason, 'login_required')
      assert.equal(body.requiresManual, true)
      assert.match(body.error, /login/i)
      assert.equal(body.finalUrl, verificationUrl)
    },
  )
})