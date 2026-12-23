import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { chromium, type BrowserContext, type Page } from 'playwright'

import {
  extractWithFallback,
  type ExtractionResult,
} from './extract.ts'
import type { FetchedHtml } from './fetch.ts'
import { isVerificationPage } from './verification.ts'

export interface BrowserSession {
  context: BrowserContext
  close(): Promise<void>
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
  pollMs?: number
  navigationTimeoutMs?: number
}

export async function fetchAuthenticated(
  session: BrowserSession,
  target: URL,
  options: AuthenticatedFetchOptions = {},
): Promise<FetchedHtml | null> {
  const page = await session.context.newPage()
  const loginTimeoutMs = options.loginTimeoutMs ?? 180_000
  const pollMs = options.pollMs ?? 500
  const navigationTimeoutMs = options.navigationTimeoutMs ?? 30_000
  let navigationError: unknown = null

  console.log(
    `[browser] Abra a janela do navegador e faça login em ${target.origin}${target.pathname}. A extração retomará automaticamente.`,
  )

  try {
    await page.bringToFront().catch(() => {})
    await page.goto(target.href, {
      waitUntil: 'domcontentloaded',
      timeout: navigationTimeoutMs,
    })
  } catch (error) {
    navigationError = error
  }

  if (navigationError) {
    const html = await page.content().catch(() => '')
    const isVerification = isVerificationPage(html, page.url())
    const hasProduct = await pageHasProduct(page, html)

    if (!isVerification && !hasProduct) {
      await page.close().catch(() => {})
      throw navigationError
    }
  }

  const deadline = Date.now() + loginTimeoutMs

  try {
    while (Date.now() < deadline) {
      for (const candidate of session.context.pages()) {
        const html = await candidate.content().catch(() => '')
        if (!html) continue

        const finalUrl = candidate.url()

        if (isVerificationPage(html, finalUrl)) continue
        if (await pageHasProduct(candidate, html)) {
          return { html, finalUrl }
        }
      }

      await new Promise((resolve) => setTimeout(resolve, pollMs))
    }

    return null
  } finally {
    await page.close().catch(() => {})
  }
}

export interface AuthenticatedExtractorOptions {
  headless?: boolean
  userDataDir?: string
  loginTimeoutMs?: number
  browserSession?: BrowserSession
}

export function createAuthenticatedExtractor(
  options: AuthenticatedExtractorOptions = {},
): (url: string) => Promise<ExtractionResult> {
  let sessionPromise: Promise<BrowserSession> | null = null

  const getSession = async (): Promise<BrowserSession> => {
    if (options.browserSession) return options.browserSession

    sessionPromise ??= createBrowserSession({
      headless:
        options.headless ??
        (process.env.BROWSER_HEADLESS === '1' ||
          process.env.BROWSER_HEADLESS === 'true'),
      userDataDir: options.userDataDir,
    }).catch((error) => {
      sessionPromise = null
      throw error
    })

    return sessionPromise
  }

  return async (url: string) => {
    return extractWithFallback(url, {
      authenticate: async (target) => {
        const session = await getSession()
        return fetchAuthenticated(session, target, {
          loginTimeoutMs: options.loginTimeoutMs,
        })
      },
    })
  }
}