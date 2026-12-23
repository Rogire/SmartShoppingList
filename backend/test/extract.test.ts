import assert from 'node:assert/strict'
import test from 'node:test'

import { extractFromHtml, extractFromUrl } from '../src/extract.ts'

test('extractFromHtml reads a JSON-LD Product offer', () => {
  const html = `
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": "Cafeteira Teste",
        "image": { "@type": "ImageObject", "url": "https://loja.exemplo/foto.jpg" },
        "offers": {
          "@type": "Offer",
          "price": "R$ 1.299,00",
          "priceCurrency": "BRL"
        },
        "brand": { "@type": "Brand", "name": "Marca Teste" }
      }
    </script>
  `

  const result = extractFromHtml(html, 'https://loja.exemplo/produto/123')

  assert.ok(result)
  assert.equal(result.title, 'Cafeteira Teste')
  assert.equal(result.store, 'Marca Teste')
  assert.equal(result.price, 1299)
  assert.equal(result.currency, 'BRL')
  assert.equal(result.imageUrl, 'https://loja.exemplo/foto.jpg')
})

test('extractFromHtml falls back to Open Graph metadata', () => {
  const html = `
    <title>Página sem produto</title>
    <meta property="og:title" content="Air Fryer Teste" />
    <meta property="og:site_name" content="Loja Exemplo" />
    <meta property="og:image" content="/foto-airfryer.jpg" />
    <meta property="product:price:amount" content="249,90" />
    <meta property="product:price:currency" content="BRL" />
  `

  const result = extractFromHtml(html, 'https://loja.exemplo/produto/456')

  assert.ok(result)
  assert.equal(result.title, 'Air Fryer Teste')
  assert.equal(result.store, 'Loja Exemplo')
  assert.equal(result.price, 249.9)
  assert.equal(result.currency, 'BRL')
  assert.equal(result.imageUrl, 'https://loja.exemplo/foto-airfryer.jpg')
})

test('extractFromHtml falls back to a visible price selector', () => {
  const html = `
    <title>Página de categoria</title>
    <meta property="og:title" content="Air Fryer 4L" />
    <meta property="og:site_name" content="Loja Exemplo" />
    <h1>Air Fryer 4L</h1>
    <div class="price">R$ 89,90</div>
    <img src="/foto-airfryer.jpg" alt="" />
  `

  const result = extractFromHtml(html, 'https://loja.exemplo/produto/789')

  assert.ok(result)
  assert.equal(result.title, 'Air Fryer 4L')
  assert.equal(result.store, 'Loja Exemplo')
  assert.equal(result.price, 89.9)
  assert.equal(result.imageUrl, 'https://loja.exemplo/foto-airfryer.jpg')
})

test('extractFromUrl fetches a safe page and extracts the product', async () => {
  const html = `
    <script type="application/ld+json">
      {
        "@type": "Product",
        "name": "Cafeteira Remota",
        "offers": { "@type": "Offer", "price": "R$ 99,90", "priceCurrency": "BRL" }
      }
    </script>
  `

  const result = await extractFromUrl(
    'https://loja.exemplo/produto/123',
    async () => html,
  )

  assert.ok(result)
  assert.equal(result.title, 'Cafeteira Remota')
  assert.equal(result.price, 99.9)
  assert.equal(result.currency, 'BRL')
})

test('extractFromUrl refuses unsafe URLs without fetching them', async () => {
  let called = false
  const result = await extractFromUrl(
    'http://localhost:3001/api/extract',
    async () => {
      called = true
      return '<html></html>'
    },
  )

  assert.equal(result, null)
  assert.equal(called, false)
})