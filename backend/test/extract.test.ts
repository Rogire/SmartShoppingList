import assert from 'node:assert/strict'
import test from 'node:test'

import { createAuthenticatedExtractor } from '../src/browser.ts'
import { buildExtractOptions, extractFromHtml, extractFromUrl } from '../src/extract.ts'
import { fetchWithBrowser } from '../src/fetch.ts'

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

test('store comes from the URL instead of page metadata', () => {
  const html = `
    <meta property="og:site_name" content="Loja Exemplo" />
    <meta property="og:title" content="Fone Teste" />
    <meta property="og:image" content="/fone.jpg" />
    <meta property="product:price:amount" content="99,90" />
    <meta property="product:price:currency" content="BRL" />
    <script type="application/ld+json">
      {
        "@type": "Product",
        "name": "Fone Teste",
        "brand": { "@type": "Brand", "name": "Marca Interna" },
        "offers": { "@type": "Offer", "price": "R$ 99,90", "priceCurrency": "BRL" }
      }
    </script>
  `

  const mercadolivre = extractFromHtml(
    html,
    'https://www.mercadolivre.com.br/produto/fone-teste/p/MLB12345678',
  )
  assert.ok(mercadolivre)
  assert.equal(mercadolivre.store, 'Mercado Livre')

  const amazon = extractFromHtml(html, 'https://www.amazon.com.br/dp/B013W9NES0')
  assert.ok(amazon)
  assert.equal(amazon.store, 'Amazon')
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
    async () => '<html><body><p>Página em carregamento</p></body></html>',
    {
      browserFetch: async () => html,
    },
  )

  assert.ok(result)
  assert.equal(result.title, 'Cafeteira Remota')
  assert.equal(result.price, 99.9)
  assert.equal(result.currency, 'BRL')
})

test('extractFromUrl defaults to the headless browser fetcher', () => {
  const options = buildExtractOptions(async () => '<html></html>')

  assert.equal(options.browserFetch, fetchWithBrowser)
})

test('API extractor uses the browser fetcher before static HTML', async () => {
  const staticHtml = '<html><body><p>carregando</p></body></html>'
  const browserHtml = `
    <html>
      <head><title>Fone Teste</title></head>
      <body>
        <h1>Fone Teste</h1>
        <div class="price">R$ 42,00</div>
      </body>
    </html>
  `

  const extract = createAuthenticatedExtractor({
    fetchHtml: async () => staticHtml,
    browserFetch: async () => browserHtml,
  })

  const result = await extract('https://loja.exemplo/produto/123')

  assert.ok(result.product)
  assert.equal(result.product.title, 'Fone Teste')
  assert.equal(result.product.price, 42)
})

test('API extractor opens the authenticated browser when the page redirects to login', async () => {
  const blocked =
    '<html><body>Faça login para continuar. Entre ou crie uma conta para ver o anúncio.</body></html>'
  const productHtml = `
    <script type="application/ld+json">
      {
        "@type": "Product",
        "name": "Fone Teste",
        "brand": { "@type": "Brand", "name": "Marca Interna" },
        "offers": { "@type": "Offer", "price": "R$ 42,00", "priceCurrency": "BRL" }
      }
    </script>
  `
  const productUrl =
    'https://www.mercadolivre.com.br/produto/fone-teste/p/MLB12345678'
  let openedUrl: URL | null = null

  const extract = createAuthenticatedExtractor({
    fetchHtml: async () => ({ html: blocked, finalUrl: productUrl }),
    browserFetch: async () => ({ html: blocked, finalUrl: productUrl }),
    authenticate: async (target) => {
      openedUrl = target
      return { html: productHtml, finalUrl: productUrl }
    },
  })

  const result = await extract(productUrl)

  assert.equal(openedUrl?.href, productUrl)
  assert.equal(result.status, 'success')
  assert.equal(result.product?.title, 'Fone Teste')
  assert.equal(result.product?.store, 'Mercado Livre')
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