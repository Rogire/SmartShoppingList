import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createBrowserSession,
  fetchAuthenticated,
  fetchWithPersistentBrowser,
} from '../src/browser.ts'
import { extractFromHtml } from '../src/extract.ts'

const productHtml = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <title>Produto de teste</title>
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": "Produto de teste",
        "offers": {
          "@type": "Offer",
          "price": "99.90",
          "priceCurrency": "BRL"
        }
      }
    </script>
  </head>
  <body>
    <h1>Produto de teste</h1>
    <p>R$ 99,90</p>
  </body>
</html>`

const loginHtml = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <title>Faça login</title>
  </head>
  <body>
    <h1>Faça login para continuar</h1>
    <form method="post" action="/login">
      <label for="email">E-mail</label>
      <input id="email" name="email" type="email" autocomplete="username" />
      <label for="password">Senha</label>
      <input id="password" name="password" type="password" autocomplete="current-password" />
      <button type="submit">Entrar</button>
    </form>
  </body>
</html>`

function createTestServer() {
  const requests: string[] = []
  let loginAttempts = 0

  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    requests.push(`${request.method} ${url.pathname}`)
    const cookies = request.headers.cookie ?? ''
    const authenticated = cookies.includes('session=valid')

    if (url.pathname === '/login' && request.method === 'POST') {
      let body = ''
      request.on('data', (chunk) => {
        body += chunk
      })
      request.on('end', () => {
        loginAttempts += 1
        response.writeHead(303, {
          location: '/product',
          'set-cookie': 'session=valid; Path=/; HttpOnly; SameSite=Lax',
        })
        response.end()
      })
      return
    }

    if (url.pathname === '/product') {
      if (authenticated) {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        response.end(productHtml)
        return
      }

      response.writeHead(302, { location: '/login' })
      response.end()
      return
    }

    if (url.pathname === '/login') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      response.end(loginHtml)
      return
    }

    response.writeHead(404, { 'content-type': 'text/plain' })
    response.end('Not found')
  })

  return {
    server,
    requests,
    getLoginAttempts: () => loginAttempts,
  }
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  throw new Error('A condição esperada não foi satisfeita em tempo hábil.')
}

test(
  'authenticated extractor logs in through the manual browser flow',
  { skip: process.env.RUN_BROWSER_TESTS !== '1' },
  async () => {
    const { server, requests, getLoginAttempts } = createTestServer()
    const profileDir = await mkdtemp(join(tmpdir(), 'smart-shop-list-browser-'))

    await new Promise<void>((resolve, reject) => {
      server.listen(0, '127.0.0.1', resolve)
      server.once('error', reject)
    })

    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Não foi possível obter a porta do servidor de teste.')
    }

    const baseUrl = `http://127.0.0.1:${address.port}`
    const session = await createBrowserSession({
      headless: true,
      userDataDir: profileDir,
    })

    try {
      const target = new URL(`${baseUrl}/product`)
      const extraction = fetchAuthenticated(session, target, {
        loginTimeoutMs: 20_000,
        navigationTimeoutMs: 5_000,
      })

      await waitFor(
        () =>
          [...session.context.pages()].some((page) =>
            page.url().includes('/login'),
          ),
        10_000,
      )

      const loginPage = [...session.context.pages()].find((page) =>
        page.url().includes('/login'),
      )
      assert.ok(loginPage, 'Página de login não foi encontrada.')

      await loginPage.fill('input[name="email"]', 'user@example.test')
      await loginPage.fill('input[name="password"]', 'senha-de-teste')
      await loginPage.click('button[type="submit"]')

      const result = await extraction

      assert.ok(result, 'A extração autenticada não retornou o produto.')
      assert.equal(result.finalUrl, `${baseUrl}/product`)
      assert.match(result.html, /Produto de teste/)
      assert.equal(getLoginAttempts(), 1)

      const product = extractFromHtml(result.html, result.finalUrl)
      assert.ok(product, 'O HTML autenticado não trouxe um produto.')
      assert.equal(product.title, 'Produto de teste')
      assert.equal(product.price, 99.9)

      const second = await fetchAuthenticated(session, target, {
        loginTimeoutMs: 5_000,
        navigationTimeoutMs: 5_000,
      })
      assert.ok(second, 'A segunda extração autenticada não retornou o produto.')
      assert.equal(second.finalUrl, `${baseUrl}/product`)
      assert.equal(getLoginAttempts(), 1)
      assert.equal(
        session.context
          .pages()
          .filter((candidate) => !candidate.isClosed() && candidate.url() !== 'about:blank')
          .length,
        1,
        'A segunda autenticação deve reutilizar a aba em vez de abrir uma nova.',
      )
      assert.ok(
        requests.some((request) => request === 'GET /product'),
        'O servidor de teste não recebeu as requisições esperadas.',
      )
    } finally {
      await session.close()
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      })
      await rm(profileDir, { recursive: true, force: true })
    }
  },
)

test(
  'persistent browser leaves an open login page untouched instead of re-navigating',
  { skip: process.env.RUN_BROWSER_TESTS !== '1' },
  async () => {
    const { server, requests } = createTestServer()
    const profileDir = await mkdtemp(join(tmpdir(), 'smart-shop-list-browser-'))

    await new Promise<void>((resolve, reject) => {
      server.listen(0, '127.0.0.1', resolve)
      server.once('error', reject)
    })

    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Não foi possível obter a porta do servidor de teste.')
    }

    const baseUrl = `http://127.0.0.1:${address.port}`
    const session = await createBrowserSession({
      headless: true,
      userDataDir: profileDir,
    })

    try {
      const page = await session.context.newPage()
      session.page = page
      await page.goto(`${baseUrl}/login`)

      const productRequestsBefore = requests.filter(
        (request) => request === 'GET /product',
      ).length
      const result = await fetchWithPersistentBrowser(
        session,
        new URL(`${baseUrl}/product`),
      )

      assert.equal(
        new URL(result.finalUrl).pathname,
        '/login',
        'A aba de login não deve ser re-navegada para o produto.',
      )
      assert.match(result.html, /Faça login/)
      assert.equal(
        requests.filter((request) => request === 'GET /product').length,
        productRequestsBefore,
        'A navegação para o produto não deveria ter sido feita.',
      )
    } finally {
      await session.close()
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      })
      await rm(profileDir, { recursive: true, force: true })
    }
  },
)