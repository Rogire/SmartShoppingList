import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'

import { fetchWithBrowser } from '../src/fetch.ts'
import { extractFromHtml } from '../src/extract.ts'

async function startPricePageServer() {
  const server = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(`<!doctype html>
      <html>
        <head>
          <meta property="og:title" content="Fone Teste" />
          <meta property="og:site_name" content="Loja Exemplo" />
        </head>
        <body>
          <h1>Fone Teste</h1>
          <div class="price">carregando</div>
          <script>
            setTimeout(() => {
              document.querySelector('.price').textContent = 'R$ 42,00'
            }, 250)
          </script>
        </body>
      </html>`)
  })

  server.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))

  const address = server.address()
  assert.equal(typeof address, 'object')
  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('Server did not bind to a TCP port')
  }

  return {
    url: `http://127.0.0.1:${address.port}/fone`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      }),
  }
}

test(
  'browser fallback renders JavaScript-injected prices',
  { skip: process.env.RUN_BROWSER_TESTS !== '1', timeout: 60_000 },
  async () => {
    const server = await startPricePageServer()

    try {
      const fetched = await fetchWithBrowser(new URL(server.url))
      const product = extractFromHtml(fetched.html, fetched.finalUrl)

      assert.ok(product)
      assert.equal(product.title, 'Fone Teste')
      assert.equal(product.price, 42)
      assert.equal(product.currency, 'BRL')
    } finally {
      await server.close()
    }
  },
)