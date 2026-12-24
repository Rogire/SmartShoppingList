import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { extractWithFallback } from '../src/extract.ts'

interface FixtureCase {
  name: string
  file: string
  url: string
  title: string
  price: number
  imageUrl: string
  site: 'mercadolivre' | 'amazon' | 'aliexpress' | 'shopee'
}

const cases: FixtureCase[] = [
  {
    name: 'Mercado Livre',
    file: 'mercadolivre.html',
    url: 'https://www.mercadolivre.com.br/observador-celeste-20cm/MLB1234567890?th=1&utm_source=facebook',
    title: 'Observador Celeste 20 cm',
    price: 89.9,
    imageUrl: 'https://static.mlstatic.com/observador-celeste.jpg',
    site: 'mercadolivre',
  },
  {
    name: 'Amazon',
    file: 'amazon.html',
    url: 'https://www.amazon.com.br/dp/B013W9NES0?th=1&psc=1&gclid=tracking',
    title: 'Observador Celeste 20 cm',
    price: 89.9,
    imageUrl: 'https://m.media-amazon.com/images/observador.jpg',
    site: 'amazon',
  },
  {
    name: 'AliExpress',
    file: 'aliexpress.html',
    url: 'https://www.aliexpress.com/item/1005006176087351.html?spm=tracking&ref_id=x',
    title: 'Observador Celeste 20 cm',
    price: 89.9,
    imageUrl: 'https://ae01.alicdn.com/observador.jpg',
    site: 'aliexpress',
  },
  {
    name: 'Shopee',
    file: 'shopee.html',
    url: 'https://shopee.com.br/air-fryer-teste.123456.789012345?itm_id=123&shop_id=456',
    title: 'Observador Celeste 20 cm',
    price: 89.9,
    imageUrl: 'https://shp.is/observador',
    site: 'shopee',
  },
]

const loadingHtml = '<html><body><p>Página em carregamento</p></body></html>'

for (const fixture of cases) {
  test(`${fixture.name}: extracts the product from the headless browser and canonicalizes the URL`, async () => {
    const html = readFileSync(
      join(import.meta.dirname, 'fixtures', fixture.file),
      'utf8',
    )

    const result = await extractWithFallback(fixture.url, {
      fetchHtml: async () => ({ html: loadingHtml, finalUrl: fixture.url }),
      browserFetch: async () => ({ html, finalUrl: fixture.url }),
    })

    assert.equal(result.status, 'success')
    assert.equal(result.site, fixture.site)
    assert.ok(result.product)
    assert.equal(result.product.title, fixture.title)
    assert.equal(result.product.price, fixture.price)
    assert.equal(result.product.currency, 'BRL')
    assert.equal(result.product.imageUrl, fixture.imageUrl)
    assert.ok(
      result.warnings.some((warning) => /navegador/i.test(warning)),
      'the browser result should be used first',
    )

    assert.ok(result.canonicalUrl)
    assert.equal(
      result.canonicalUrl?.includes('utm_source'),
      false,
      'canonical URL should not keep tracking parameters',
    )
    assert.equal(result.canonicalUrl?.includes('?th='), false)
  })

  test(`${fixture.name}: falls back to static HTML when the browser is unavailable`, async () => {
    const html = readFileSync(
      join(import.meta.dirname, 'fixtures', fixture.file),
      'utf8',
    )

    const result = await extractWithFallback(fixture.url, {
      fetchHtml: async () => ({ html, finalUrl: fixture.url }),
      browserFetch: async () => {
        throw new Error('the browser is unavailable')
      },
    })

    assert.equal(result.status, 'success')
    assert.equal(result.site, fixture.site)
    assert.ok(result.product)
    assert.equal(result.product.title, fixture.title)
    assert.equal(result.product.price, fixture.price)
    assert.ok(
      result.warnings.some((warning) => /fallback do navegador/i.test(warning)),
      'the static fallback should be reported',
    )
  })
}