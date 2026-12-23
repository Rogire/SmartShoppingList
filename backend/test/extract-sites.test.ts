import assert from 'node:assert/strict'
import test from 'node:test'

import { extractFromHtml } from '../src/extract.ts'

test('Mercado Livre adapter reads title, price and store', () => {
  const html = `
    <!doctype html>
    <html>
      <head>
        <meta property="og:title" content="Cafeteira Teste 1L" />
        <meta property="og:site_name" content="Mercado Livre" />
        <meta property="og:image" content="https://ml.example/coffee.jpg" />
      </head>
      <body>
        <h1 id="productTitle">Cafeteira Teste 1L</h1>
        <div class="price-tag__price">
          <span class="price-tag__amount">R$ 1.299,00</span>
        </div>
      </body>
    </html>
  `

  const product = extractFromHtml(html, 'https://www.mercadolivre.com.br/cafeteira-1l')

  assert.ok(product)
  assert.equal(product.title, 'Cafeteira Teste 1L')
  assert.equal(product.store, 'Mercado Livre')
  assert.equal(product.price, 1299)
  assert.equal(product.currency, 'BRL')
  assert.equal(product.imageUrl, 'https://ml.example/coffee.jpg')
})

test('Amazon adapter combines split price spans and reads the product title', () => {
  const html = `
    <!doctype html>
    <html>
      <head>
        <meta property="og:title" content="Fone Bluetooth Teste" />
        <meta property="og:site_name" content="Amazon.com.br" />
        <meta property="og:image" content="https://m.media-amazon.com/images/fone.jpg" />
      </head>
      <body>
        <span id="productTitle">Fone Bluetooth Teste</span>
        <div id="corePrice_feature_div" class="a-price">
          <span class="a-price-whole">2.173</span>
          <span class="a-price-decimal">,</span>
          <span class="a-price-fraction">46</span>
          <span class="a-offscreen">R$ 2.173,46</span>
        </div>
      </body>
    </html>
  `

  const product = extractFromHtml(
    html,
    'https://www.amazon.com.br/dp/B013W9NES0?th=1&psc=1&dib=xyz',
  )

  assert.ok(product)
  assert.equal(product.title, 'Fone Bluetooth Teste')
  assert.equal(product.price, 2173.46)
  assert.equal(product.currency, 'BRL')
  assert.equal(product.imageUrl, 'https://m.media-amazon.com/images/fone.jpg')
})

test('AliExpress adapter reads the offer price from JSON-LD and visible markup', () => {
  const html = `
    <!doctype html>
    <html>
      <head>
        <meta property="og:title" content="Kit RAM DDR3 Teste" />
        <meta property="og:site_name" content="AliExpress" />
        <meta property="og:image" content="https://ae.example/ram.jpg" />
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "Kit RAM DDR3 Teste",
            "image": "https://ae.example/ram.jpg",
            "offers": {
              "@type": "Offer",
              "price": "35.82",
              "priceCurrency": "BRL"
            }
          }
        </script>
      </head>
      <body>
        <h1>Kit RAM DDR3 Teste</h1>
        <div class="product-price-value">R$ 35,82</div>
      </body>
    </html>
  `

  const product = extractFromHtml(
    html,
    'https://www.aliexpress.com/item/1005006176087351.html',
  )

  assert.ok(product)
  assert.equal(product.title, 'Kit RAM DDR3 Teste')
  assert.equal(product.price, 35.82)
  assert.equal(product.currency, 'BRL')
  assert.equal(product.imageUrl, 'https://ae.example/ram.jpg')
})

test('Shopee adapter reads the price and product heading', () => {
  const html = `
    <!doctype html>
    <html>
      <head>
        <meta property="og:title" content="Air Fryer Teste" />
        <meta property="og:site_name" content="Shopee" />
        <meta property="og:image" content="https://shopee.example/airfryer.jpg" />
      </head>
      <body>
        <h1>Air Fryer Teste</h1>
        <div class="LastProductPrice">R$ 123,45</div>
      </body>
    </html>
  `

  const product = extractFromHtml(
    html,
    'https://shopee.com.br/air-fryer-teste.123456.789012345',
  )

  assert.ok(product)
  assert.equal(product.title, 'Air Fryer Teste')
  assert.equal(product.price, 123.45)
  assert.equal(product.currency, 'BRL')
  assert.equal(product.imageUrl, 'https://shopee.example/airfryer.jpg')
})

test('generic HTML extraction still works when the URL is not a known marketplace', () => {
  const html = `
    <title>Página sem produto</title>
    <meta property="og:title" content="Air Fryer Teste" />
    <meta property="og:site_name" content="Loja Exemplo" />
    <meta property="og:image" content="/foto-airfryer.jpg" />
    <meta property="product:price:amount" content="249,90" />
    <meta property="product:price:currency" content="BRL" />
  `

  const product = extractFromHtml(html, 'https://loja.exemplo/produto/456')

  assert.ok(product)
  assert.equal(product.title, 'Air Fryer Teste')
  assert.equal(product.price, 249.9)
})