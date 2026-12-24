import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { chromium, type BrowserContext, type Page } from 'playwright'

import {
  extractWithFallback,
  type ExtractionResult,
} from './extract.ts'

import { fetchStaticHtml } from './fetch.ts'
import type { FetchedHtml, FetchHtml } from './fetch.ts'
import { classifyPage, type PageKind } from './verification.ts'

export interface BrowserSession {
  context: BrowserContext
  page?: Page
  close(): Promise<void>
}

function isBrowserAlive(session: BrowserSession): boolean {
  try {
    return !session.context.isClosed()
  } catch {
    return false
  }
}

/**
 * Reaproveita a aba já aberta em vez de criar outra. Quando o usuário faz login
 * ou resolve um captcha, a aba é o mesmo contexto de sessão: abrir uma nova
 * aba pode fazer o site considerar um navegador/aba diferente e redirecionar
 * para o anti-bot.
 */
async function getReusablePage(session: BrowserSession): Promise<Page> {
  if (!isBrowserAlive(session)) {
    throw new Error('A sessão do Chromium foi encerrada.')
  }

  if (session.page && !session.page.isClosed()) {
    return session.page
  }

  const page = await session.context.newPage()
  session.page = page
  return page
}

function sameHost(left: string, right: string): boolean {
  try {
    return new URL(left).host === new URL(right).host
  } catch {
    return false
  }
}

/**
 * Recria o contexto do Chromium quando a janela foi fechada. O perfil
 * persistente preserva cookies e sessão de login.
 */
export async function ensureBrowserSession(
  current: BrowserSession | null | undefined,
  create: () => Promise<BrowserSession>,
): Promise<BrowserSession> {
  if (current && isBrowserAlive(current)) return current

  if (current) {
    await current.close().catch(() => {})
  }

  return create()
}

export interface BrowserSessionOptions {
  userDataDir?: string
  headless?: boolean
}

const DEFAULT_PROFILE_DIR = () =>
  join(homedir(), '.smart-shopping-list', 'browser-profile')

export async function createBrowserSession(
  options: BrowserSessionOptions = {},
): Promise<BrowserSession> {
  const userDataDir = options.userDataDir ?? DEFAULT_PROFILE_DIR()
  mkdirSync(userDataDir, { recursive: true })

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: options.headless ?? false,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    viewport: { width: 1366, height: 900 },
  })

  return {
    context,
    page: undefined,
    close: async () => {
      await context.close()
    },
  }
}

async function pageHasProduct(page: Page, html: string): Promise<boolean> {
  return page
    .evaluate((documentHtml) => {
      const scripts = Array.from(
        documentHtml.matchAll(
          /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
        ),
      )

      for (const [, content] of scripts) {
        try {
          if (JSON.stringify(JSON.parse(content)).includes('"Product"')) {
            return true
          }
        } catch {
          // Ignore malformed JSON-LD blocks.
        }
      }

      const selectors = [
        'meta[property="product:price:amount"]',
        'meta[itemprop="price"]',
        'meta[property="og:price:amount"]',
        '#corePrice_feature_div',
        '.priceBigPrice',
        '.andes-money-amount',
        '[data-testid="price"]',
      ]

      return selectors.some((selector) => {
        const element = document.querySelector(selector)
        if (!element) return false

        if ('content' in element) {
          return Boolean((element as HTMLMetaElement).content?.trim())
        }

        return Boolean((element.textContent ?? '').trim())
      })
    }, html)
    .catch(() => false)
}

export interface AuthenticatedFetchOptions {
  loginTimeoutMs?: number
  navigationTimeoutMs?: number
  pollIntervalMs?: number
  captchaGraceMs?: number
}

export type AuthenticatedStatus =
  | 'success'
  | 'requires_login'
  | 'captcha'
  | 'blocked'
  | 'timeout'
  | 'error'

export interface AuthenticatedResult extends FetchedHtml {
  status: AuthenticatedStatus
  pageKind: PageKind
  error?: string
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function fetchWithPersistentBrowser(
  session: BrowserSession,
  url: URL,
): Promise<FetchedHtml> {
  // Reaproveita a aba atual. Criar uma nova aba a cada extração destrói o
  // contexto visual/observável do usuário e pode fazer o site tratar a
  // requisição como um acesso novo (anti-bot).
  const page = await getReusablePage(session)

  const currentHtml = await page.content().catch(() => '')
  const currentUrl = page.url()
  const currentKind = classifyPage(currentHtml, currentUrl).kind

  // Se a aba já está na tela de login/captcha do site, não a mande de volta
  // para o produto: essa navegação pode ser interpretada como acesso novo e
  // redirecionar para o anti-bot. A autenticação assume o controle dela.
  if (
    sameHost(currentUrl, url.href) &&
    (currentKind === 'login' || currentKind === 'captcha' || currentKind === 'blocked')
  ) {
    return { html: currentHtml, finalUrl: currentUrl }
  }

  await page.goto(url.href, {
    waitUntil: 'domcontentloaded',
    timeout: 30_000,
  })
  await page.waitForTimeout(1_200)

  let html = await page.content().catch(() => '')
  let finalUrl = page.url()
  let kind = classifyPage(html, finalUrl).kind

  // Páginas de login/captcha não têm preço; a autenticação vai assumir
  // controle delas. Para páginas de produto, espera um pouco mais para o
  // JavaScript preencher o preço antes de devolver o HTML.
  if (kind !== 'login' && kind !== 'captcha' && kind !== 'blocked') {
    const deadline = Date.now() + 8_000

    while (Date.now() < deadline) {
      if (await pageHasProduct(page, html)) {
        return { html, finalUrl }
      }
      await sleep(300)
      html = await page.content().catch(() => '')
      finalUrl = page.url()
      kind = classifyPage(html, finalUrl).kind

      if (kind !== 'unknown') break
    }
  }

  // A aba fica aberta de propósito: `fetchAuthenticated` reutiliza a mesma
  // aba para login/captcha em vez de criar outra.
  return { html, finalUrl }
}

function statusForKind(kind: PageKind): AuthenticatedStatus {
  switch (kind) {
    case 'product':
      return 'success'
    case 'login':
      return 'requires_login'
    case 'captcha':
      return 'captcha'
    case 'blocked':
      return 'blocked'
    default:
      return 'timeout'
  }
}

export async function fetchAuthenticated(
  session: BrowserSession,
  target: URL,
  options: AuthenticatedFetchOptions = {},
): Promise<AuthenticatedResult | null> {
  const loginTimeoutMs = options.loginTimeoutMs ?? 180_000
  const navigationTimeoutMs = options.navigationTimeoutMs ?? 30_000
  const pollMs = options.pollIntervalMs ?? 500
  const captchaGraceMs = options.captchaGraceMs ?? 120_000

  if (!isBrowserAlive(session)) {
    return {
      status: 'error',
      html: '',
      finalUrl: target.href,
      pageKind: 'unknown',
      error: 'A sessão do Chromium foi encerrada.',
    }
  }

  const deadline = Date.now() + loginTimeoutMs
  let captchaDeadline = Date.now() + captchaGraceMs

  let page: Page | null = null
  let lastHtml = ''
  let lastUrl = target.href
  let lastKind: PageKind = 'unknown'
  let frontedFor: string | null = null

  try {
    // Reaproveita a aba aberta pelo navegador persistente. Criar uma nova
    // aba aqui é o que costuma fazer o Shopee/AliExpress tratar o acesso como
    // novo e redirecionar para o anti-bot, mesmo depois do login.
    page = await getReusablePage(session)

    if (!isBrowserAlive(session) || page.isClosed()) {
      return {
        status: 'error',
        html: lastHtml,
        finalUrl: lastUrl,
        pageKind: lastKind,
        error: 'A sessão do Chromium foi encerrada.',
      }
    }

    const currentHtml = await page.content().catch(() => '')
    const currentUrl = page.url()
    const currentKind = classifyPage(currentHtml, currentUrl).kind
    const isChallengePage =
      currentKind === 'login' ||
      currentKind === 'captcha' ||
      currentKind === 'blocked'

    if (sameHost(currentUrl, target.href) && isChallengePage) {
      // O usuário já está na tela de login/captcha do mesmo site. Navegar de
      // novo para o produto pode ser lido como acesso novo; deixamos a tela
      // atual na frente para ele resolver ali.
      console.log(
        `[browser] Reutilizando aba atual (${currentKind}): ${currentUrl}`,
      )
    } else {
      await page.goto(target.href, {
        waitUntil: 'load',
        timeout: navigationTimeoutMs,
      })
    }

    lastHtml = await page.content().catch(() => '')
    lastUrl = page.url()
    lastKind = classifyPage(lastHtml, lastUrl).kind

    if (lastKind !== 'product') {
      await page.bringToFront().catch(() => {})
      frontedFor = lastKind
    }

    while (Date.now() < deadline) {
      if (!isBrowserAlive(session) || page.isClosed()) {
        return {
          status: 'error',
          html: lastHtml,
          finalUrl: lastUrl,
          pageKind: lastKind,
          error: 'A sessão do Chromium foi encerrada.',
        }
      }

      const html = await page.content().catch(() => '')
      const finalUrl = page.url()
      lastHtml = html
      lastUrl = finalUrl

      const classification = classifyPage(html, finalUrl)
      lastKind = classification.kind

      if (
        classification.kind !== 'product' &&
        frontedFor !== classification.kind
      ) {
        // Mantém a tela de login/captcha na frente para o usuário resolver
        // direto na aba que a sessão está usando.
        await page.bringToFront().catch(() => {})
        frontedFor = classification.kind
      }

      if (
        classification.kind === 'product' ||
        (classification.kind === 'unknown' &&
          (await pageHasProduct(page, html)))
      ) {
        console.log('[browser] Produto encontrado na aba do link.')
        return {
          status: 'success',
          html,
          finalUrl,
          pageKind: 'product',
        }
      }

      if (classification.kind === 'captcha') {
        if (Date.now() > captchaDeadline) {
          console.log('[browser] Captcha persistente após aguardar.')
          return {
            status: 'captcha',
            html: lastHtml,
            finalUrl: lastUrl,
            pageKind: 'captcha',
          }
        }
      } else if (classification.kind === 'blocked') {
        if (Date.now() > captchaDeadline) {
          console.log('[browser] Bloqueio persistente após aguardar.')
          return {
            status: 'blocked',
            html: lastHtml,
            finalUrl: lastUrl,
            pageKind: 'blocked',
          }
        }
      } else if (classification.kind === 'login') {
        // O usuário pode ainda estar no login; reinicia o prazo da captcha.
        captchaDeadline = Date.now() + captchaGraceMs
      }

      await sleep(pollMs)
    }

    return {
      status: statusForKind(lastKind),
      html: lastHtml,
      finalUrl: lastUrl,
      pageKind: lastKind,
    }
  } catch (error) {
    if (!isBrowserAlive(session)) return null

    return {
      status: 'error',
      html: lastHtml,
      finalUrl: lastUrl,
      pageKind: lastKind,
      error: error instanceof Error ? error.message : String(error),
    }
  } finally {
    // Não fecha a aba de propósito: ela permanece como aba de login/captcha
    // para a próxima tentativa reutilizar o mesmo contexto de sessão.
  }
}

export interface AuthenticatedExtractorOptions {
  headless?: boolean
  userDataDir?: string
  loginTimeoutMs?: number
  browserSession?: BrowserSession
  fetchHtml?: FetchHtml
  browserFetch?: FetchHtml
  authenticate?: (url: URL) => Promise<FetchedHtml | AuthenticatedResult | null>
}

export function createAuthenticatedExtractor(
  options: AuthenticatedExtractorOptions = {},
): (url: string) => Promise<ExtractionResult> {
  let sessionPromise: Promise<BrowserSession> | null = null

  const getSession = async (): Promise<BrowserSession> => {
    if (options.browserSession && isBrowserAlive(options.browserSession)) {
      return options.browserSession
    }

    const create = async (): Promise<BrowserSession> => {
      try {
        return await createBrowserSession({
          headless:
            options.headless ??
            (process.env.BROWSER_HEADLESS === '1' ||
              process.env.BROWSER_HEADLESS === 'true'),
          userDataDir: options.userDataDir,
        })
      } catch (error) {
        sessionPromise = null
        throw error
      }
    }

    if (sessionPromise) {
      try {
        const session = await sessionPromise
        const reopened = await ensureBrowserSession(session, create)
        sessionPromise = reopened
        return reopened
      } catch (error) {
        sessionPromise = null
        throw error
      }
    }

    sessionPromise = ensureBrowserSession(null, create)
    return sessionPromise
  }

  const persistentBrowserFetch = async (url: URL) => {
    const session = await getSession()
    return fetchWithPersistentBrowser(session, url)
  }

  return async (url: string) => {
    return extractWithFallback(url, {
      fetchHtml: options.fetchHtml ?? fetchStaticHtml,
      browserFetch: options.browserFetch ?? persistentBrowserFetch,
      authenticate:
        options.authenticate ??
        (async (target) => {
          let session = await getSession()
          try {
            return await fetchAuthenticated(session, target, {
              loginTimeoutMs: options.loginTimeoutMs,
            })
          } catch (error) {
            if (isBrowserAlive(session)) throw error

            await session.close().catch(() => {})
            sessionPromise = null
            session = await getSession()
            return fetchAuthenticated(session, target, {
              loginTimeoutMs: options.loginTimeoutMs,
            })
          }
        }),
    })
  }
}