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

test('extractWithFallback uses the headless browser first when static HTML has no price', async () => {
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

test('extractWithFallback prefers the browser result when both sources have a price', async () => {
  const browserHtml = `
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": "Fone Teste",
        "offers": { "@type": "Offer", "price": "120,00", "priceCurrency": "BRL" }
      }
    </script>
  `
  const staticHtml = `
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": "Fone Teste",
        "offers": { "@type": "Offer", "price": "90,00", "priceCurrency": "BRL" }
      }
    </script>
  `

  const result = await extractWithFallback(
    'https://www.amazon.com.br/dp/B013W9NES0',
    {
      fetchHtml: async () => ({
        html: staticHtml,
        finalUrl: 'https://www.amazon.com.br/dp/B013W9NES0',
      }),
      browserFetch: async () => ({
        html: browserHtml,
        finalUrl: 'https://www.amazon.com.br/dp/B013W9NES0',
      }),
    },
  )

  assert.equal(result.status, 'success')
  assert.equal(result.product?.price, 120)
  assert.ok(result.warnings.some((warning) => /navegador/i.test(warning)))
})

test('extractWithFallback falls back to static HTML when the browser is unavailable', async () => {
  const result = await extractWithFallback(
    'https://www.amazon.com.br/dp/B013W9NES0',
    {
      fetchHtml: async () => ({
        html: productHtml,
        finalUrl: 'https://www.amazon.com.br/dp/B013W9NES0',
      }),
      browserFetch: async () => {
        throw new Error('browser unavailable')
      },
    },
  )

  assert.equal(result.status, 'success')
  assert.equal(result.product?.price, 99.9)
  assert.ok(
    result.warnings.some((warning) => /fallback do navegador/i.test(warning)),
  )
})

test('extractWithFallback falls back to static HTML when the browser has no price', async () => {
  const result = await extractWithFallback(
    'https://www.amazon.com.br/dp/B013W9NES0',
    {
      fetchHtml: async () => ({
        html: productHtml,
        finalUrl: 'https://www.amazon.com.br/dp/B013W9NES0',
      }),
      browserFetch: async () => ({
        html: '<html><body><p>Página em carregamento</p></body></html>',
        finalUrl: 'https://www.amazon.com.br/dp/B013W9NES0',
      }),
    },
  )

  assert.equal(result.status, 'success')
  assert.equal(result.product?.price, 99.9)
  assert.ok(
    result.warnings.some((warning) => /fallback do navegador/i.test(warning)),
  )
})

test('extractWithFallback can disable the browser and use static HTML only', async () => {
  const result = await extractWithFallback(
    'https://www.amazon.com.br/dp/B013W9NES0',
    {
      fetchHtml: async () => ({
        html: productHtml,
        finalUrl: 'https://www.amazon.com.br/dp/B013W9NES0',
      }),
      browserFetch: async () => {
        throw new Error('the browser must not be called')
      },
      useBrowser: false,
    },
  )

  assert.equal(result.status, 'success')
  assert.equal(result.product?.price, 99.9)
  assert.ok(
    result.warnings.some((warning) => /HTML informado/i.test(warning)),
  )
  assert.ok(
    !result.warnings.some((warning) => /navegador/i.test(warning)),
  )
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
  assert.ok(
    result.warnings.some((warning) => /login|autentica/i.test(warning)),
  )
})

test('extractWithFallback opens auth when browser hits login but static returns a hard block', async () => {
  let calls = 0

  const result = await extractWithFallback('https://meli.la/21WBnc', {
    fetchHtml: async () => ({
      html: '<html><body>Hubo un error accediendo a esta pagina.</body></html>',
      finalUrl: 'https://www.mercadolivre.com.br/',
    }),
    browserFetch: async () => ({
      html: '<html><body>Faça login para continuar. Entre ou crie uma conta.</body></html>',
      finalUrl:
        'https://www.mercadolivre.com.br/gz/account-verification?go=%2Fp%2FMLB1',
    }),
    authenticate: async () => {
      calls += 1
      return {
        html: productHtml,
        finalUrl: 'https://www.mercadolivre.com.br/p/MLB1',
      }
    },
  })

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
      browserFetch: async () => ({ html: verificationHtml, finalUrl: verificationUrl }),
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
      browserFetch: async () => {
        throw new Error('browser unavailable')
      },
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

test('extractWithFallback blocks Shopee captcha without trying to parse a fake price', async () => {
  const captchaUrl =
    'https://shopee.com.br/verify/captcha?anti_bot_tracking_id=test&scene=crawler_item'

  const result = await extractWithFallback(
    'https://shopee.com.br/product.123.456',
    {
      fetchHtml: async () => ({
        html: '<html><body>Verificação falhou. Tente novamente em alguns minutos.</body></html>',
        finalUrl: captchaUrl,
      }),
      browserFetch: async () => ({
        html: '<html><body><iframe src="https://www.google.com/recaptcha/api2/anchor"></iframe><p>Verifique que você não é um robô.</p></body></html>',
        finalUrl: captchaUrl,
      }),
    },
  )

  assert.equal(result.status, 'blocked')
  assert.equal(result.reason, 'captcha')
  assert.equal(result.product, null)
  assert.match(result.message ?? '', /captcha/i)
  assert.equal(result.finalUrl, captchaUrl)
  assert.ok(
    result.warnings.some((warning) => /captcha/i.test(warning)),
  )
})

test('extractWithFallback opens the browser for an AliExpress reCAPTCHA page', async () => {
  let authenticationCalls = 0
  const browserUrl = 'https://pt-br.aliexpress.com/item/123456.html'

  const result = await extractWithFallback(
    browserUrl,
    {
      fetchHtml: async () => ({
        html: '<html><body><p>Página em carregamento</p></body></html>',
        finalUrl: browserUrl,
      }),
      browserFetch: async () => ({
        html: '<html><body><iframe src="https://www.google.com/recaptcha/api2/anchor?k=test"></iframe><p>Confirme sua conta para continuar.</p></body></html>',
        finalUrl: browserUrl,
      }),
      authenticate: async () => {
        authenticationCalls += 1
        return {
          html: productHtml,
          finalUrl: browserUrl,
        }
      },
    },
  )

  assert.equal(result.status, 'success')
  assert.equal(result.product?.price, 99.9)
  assert.equal(authenticationCalls, 1)
})

test('extractWithFallback opens the browser for an AliExpress account confirmation page without captcha markup', async () => {
  let authenticationCalls = 0
  const browserUrl = 'https://pt-br.aliexpress.com/item/123456.html'

  const result = await extractWithFallback(
    browserUrl,
    {
      fetchHtml: async () => ({
        html: '<html><body><p>Página em carregamento</p></body></html>',
        finalUrl: browserUrl,
      }),
      browserFetch: async () => ({
        html:
          '<html><body><h1>Confirme sua conta para continuar.</h1></body></html>',
        finalUrl: browserUrl,
      }),
      authenticate: async () => {
        authenticationCalls += 1
        return {
          html: productHtml,
          finalUrl: browserUrl,
        }
      },
    },
  )

  assert.equal(result.status, 'success')
  assert.equal(result.product?.price, 99.9)
  assert.equal(authenticationCalls, 1)
})

test('extractWithFallback reports captcha when authentication lands on another captcha', async () => {
  const captchaUrl =
    'https://www.shopee.com.br/verify/captcha?anti_bot_tracking_id=after-login'

  const result = await extractWithFallback(
    'https://shopee.com.br/product.123.456',
    {
      fetchHtml: async () => ({
        html: '<html><body>Página em carregamento</body></html>',
        finalUrl: 'https://shopee.com.br/product.123.456',
      }),
      browserFetch: async () => ({
        html: '<html><body>Verifique que você não é um robô.</body></html>',
        finalUrl: captchaUrl,
      }),
      authenticate: async () => ({
        html: '<html><body>Captcha novamente.</body></html>',
        finalUrl: captchaUrl,
        pageKind: 'captcha',
      }),
    },
  )

  assert.equal(result.status, 'blocked')
  assert.equal(result.reason, 'captcha')
  assert.equal(result.product, null)
  assert.match(result.message ?? '', /captcha/i)
  assert.equal(result.finalUrl, captchaUrl)
})

test('extractWithFallback reports blocked when static HTML is blocked and the browser is unavailable', async () => {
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
  assert.ok(
    result.warnings.some((warning) => /navegador/i.test(warning)),
  )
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