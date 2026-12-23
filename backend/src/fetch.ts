import { chromium } from 'playwright'

export interface FetchedHtml {
  html: string
  finalUrl: string
}

export type FetchHtml = (url: URL) => Promise<FetchedHtml | string>

const STATIC_TIMEOUT_MS = 15_000
const BROWSER_TIMEOUT_MS = 30_000
const BROWSER_WAIT_PRICE_MS = 8_000

const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

async function fetchOnce(current: URL, hop = 0): Promise<FetchedHtml> {
  if (hop > 5) {
    throw new Error('Too many redirects')
  }

  const response = await fetch(current, {
    redirect: 'manual',
    signal: AbortSignal.timeout(STATIC_TIMEOUT_MS),
    headers: {
      accept: 'text/html,application/xhtml+xml',
      'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8',
      'user-agent': USER_AGENT,
    },
  })

  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = response.headers.get('location')
    if (!location) {
      throw new Error('Redirect without location')
    }

    const next = new URL(location, current)
    if (next.protocol !== 'http:' && next.protocol !== 'https:') {
      throw new Error('Unsafe redirect')
    }

    return fetchOnce(next, hop + 1)
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) {
    throw new Error('Response is not HTML')
  }

  return {
    html: await response.text(),
    finalUrl: current.href,
  }
}

export async function fetchStaticHtml(url: URL): Promise<FetchedHtml> {
  return fetchOnce(url)
}

export async function fetchWithBrowser(url: URL): Promise<FetchedHtml> {
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox'],
  })

  try {
    const context = await browser.newContext({
      locale: 'pt-BR',
      timezoneId: 'America/Sao_Paulo',
      userAgent: USER_AGENT,
      viewport: { width: 1366, height: 900 },
    })

    const page = await context.newPage()
    const response = await page.goto(url.href, {
      waitUntil: 'domcontentloaded',
      timeout: BROWSER_TIMEOUT_MS,
    })

    if (response && !response.ok()) {
      throw new Error(`HTTP ${response.status()}`)
    }

    await page
      .waitForFunction(
        () =>
          Boolean(
            document.querySelector('script[type="application/ld+json"]') ||
              document.querySelector('#corePrice_feature_div') ||
              document.querySelector('[itemprop="price"]') ||
              document.querySelector('.price') ||
              document.querySelector('.LastProductPrice'),
          ),
        null,
        { timeout: BROWSER_WAIT_PRICE_MS },
      )
      .catch(() => undefined)

    await page.waitForTimeout(300)

    return {
      html: await page.content(),
      finalUrl: page.url(),
    }
  } finally {
    await browser.close()
  }
}