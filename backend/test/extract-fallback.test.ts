import assert from 'node:assert/strict'
import test from 'node:test'

import {
  canonicalizeUrl,
  extractWithFallback,
} from '../src/extract.ts'

const productHtml = `
  <script type="application/ld+json">
    {
      "@context": "https://schema.org",
      "@type": "Product",
      "name": "Fone Teste",
      "offers": { "@type": "Offer", "price": "99,90", "priceCurrency": "BRL" }
    }
  </script>
`

test('extractWithFallback uses the browser when static HTML has no price', async () => {
  const result = await extractWithFallback(
    'https://www.amazon.com.br/dp/B013W9NES0?th=1',
    {
      fetchHtml: async () => ({
        html: '<html><body><p>Página em carregamento</p></body></html>',
        finalUrl: 'https://www.amazon.com.br/dp/B013W9NES0',
      }),
      browserFetch: async (url) => ({
        html: productHtml,
        finalUrl: url.href,
      }),
    },
  )

  assert.equal(result.status, 'success')
  assert.ok(result.product)
  assert.equal(result.product.title, 'Fone Teste')
  assert.equal(result.product.price, 99.9)
  assert.ok(result.warnings.some((warning) => /navegador/i.test(warning)))
})

test('extractWithFallback tries the browser when static HTML is a verification page', async () => {
  const result = await extractWithFallback(
    'https://meli.la/21WBnc',
    {
      fetchHtml: async () => ({
        html: '<html><body>Verifique sua conta para continuar.</body></html>',
        finalUrl:
          'https://www.mercadolivre.com.br/verificacao?go=%2Fp%2FMLB74552180',
      }),
      browserFetch: async (url) => ({
        html: productHtml,
        finalUrl: url.href,
      }),
    },
  )

  assert.equal(result.status, 'success')
  assert.ok(result.product)
  assert.equal(result.product.price, 99.9)
})

test('extractWithFallback opens an authenticated browser for a verification page', async () => {
  let calls = 0
  const verificationUrl =
    'https://www.mercadolivre.com.br/gz/account-verification?go=%2Fp%2FMLB1'

  const result = await extractWithFallback(
    'https://www.mercadolivre.com.br/p/MLB1',
    {
      fetchHtml: async () => ({
        html: '<html><body>Verifique sua conta para continuar.</body></html>',
        finalUrl: verificationUrl,
      }),
      authenticate: async () => {
        calls += 1
        return {
          html: productHtml,
          finalUrl: 'https://www.mercadolivre.com.br/p/MLB1',
        }
      },
    },
  )

  assert.equal(result.status, 'success')
  assert.equal(result.product?.price, 99.9)
  assert.equal(calls, 1)
  assert.ok(
    result.warnings.some((warning) => /login|autentica/i.test(warning)),
  )
})

test('extractWithFallback returns requires_login when authentication stays on the verification page', async () => {
  const verificationUrl =
    'https://www.mercadolivre.com.br/gz/account-verification?go=%2Fp%2FMLB1'
  const verificationHtml =
    '<html><body>Verifique sua conta para continuar.</body></html>'

  const result = await extractWithFallback(
    'https://www.mercadolivre.com.br/p/MLB1',
    {
      fetchHtml: async () => ({ html: verificationHtml, finalUrl: verificationUrl }),
      authenticate: async () => ({ html: verificationHtml, finalUrl: verificationUrl }),
    },
  )

  assert.equal(result.status, 'requires_login')
  assert.equal(result.reason, 'login_required')
  assert.equal(result.product, null)
  assert.match(result.message ?? '', /login/i)
  assert.equal(result.finalUrl, verificationUrl)
})

test('extractWithFallback reports browser_unavailable when login cannot open', async () => {
  const verificationUrl =
    'https://www.mercadolivre.com.br/gz/account-verification?go=%2Fp%2FMLB1'

  const result = await extractWithFallback(
    'https://www.mercadolivre.com.br/p/MLB1',
    {
      fetchHtml: async () => ({
        html: '<html><body>Verifique sua conta para continuar.</body></html>',
        finalUrl: verificationUrl,
      }),
      authenticate: async () => {
        throw new Error('navegador indisponível')
      },
    },
  )

  assert.equal(result.status, 'failed')
  assert.equal(result.reason, 'browser_unavailable')
  assert.ok(
    result.warnings.some((warning) => /navegador/i.test(warning)),
  )
})

test('extractWithFallback authenticates when the browser itself lands on verification', async () => {
  let calls = 0
  const verificationUrl =
    'https://www.mercadolivre.com.br/gz/account-verification?go=%2Fp%2FMLB1'

  const result = await extractWithFallback(
    'https://www.mercadolivre.com.br/p/MLB1',
    {
      fetchHtml: async () => ({
        html: '<html><body><p>Página em carregamento</p></body></html>',
        finalUrl: 'https://www.mercadolivre.com.br/p/MLB1',
      }),
      browserFetch: async () => ({
        html: '<html><body>Verifique sua conta para continuar.</body></html>',
        finalUrl: verificationUrl,
      }),
      authenticate: async () => {
        calls += 1
        return {
          html: productHtml,
          finalUrl: 'https://www.mercadolivre.com.br/p/MLB1',
        }
      },
    },
  )

  assert.equal(result.status, 'success')
  assert.equal(result.product?.price, 99.9)
  assert.equal(calls, 1)
})

test('extractWithFallback reports a clear failure when no HTML has a price', async () => {
  const result = await extractWithFallback(
    'https://www.shopee.com.br/product.123.456',
    {
      fetchHtml: async () => ({
        html: '<html><body>Erro de tráfego</body></html>',
        finalUrl: 'https://www.shopee.com.br/product.123.456',
      }),
      browserFetch: async () => {
        throw new Error('browser unavailable')
      },
    },
  )

  assert.equal(result.status, 'blocked')
  assert.equal(result.product, null)
  assert.ok(result.reason)
  assert.ok(result.message)
})

test('extractWithFallback rejects unsafe URLs without fetching', async () => {
  let called = false
  const result = await extractWithFallback('http://localhost:3001/', {
    fetchHtml: async () => {
      called = true
      return '<html></html>'
    },
    browserFetch: async () => {
      called = true
      return '<html></html>'
    },
  })

  assert.equal(result.status, 'failed')
  assert.equal(result.reason, 'invalid_url')
  assert.equal(called, false)
})

test('canonicalizeUrl removes tracking parameters and identifies the marketplace', () => {
  const canonical = canonicalizeUrl(
    'https://www.amazon.com.br/dp/B013W9NES0?th=1&psc=1&dib=tracking&gclid=abc',
  )

  assert.equal(canonical.site, 'amazon')
  assert.equal(canonical.sourceId, 'B013W9NES0')
  assert.equal(canonical.url.includes('dib'), false)
  assert.equal(canonical.url.includes('gclid'), false)
})