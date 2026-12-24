const ACCOUNT_VERIFICATION_PATH =
  /(?:^|\/)(?:gz\/)?account-verification(?:\/|$)/i

const VERIFICATION_PATH_WITH_GO = /\/verificacao(?:\/|$)/i

const VERIFICATION_TEXT = [
  /acesse sua conta/i,
  /faça login para continuar/i,
  /login para continuar/i,
  /verifique sua conta para (?:continuar|acessar)/i,
  /confirme sua conta para (?:continuar|acessar)/i,
  /complete a verificação/i,
  /faça a verificação/i,
  /verifique sua identidade/i,
  /confirme seu e-mail/i,
  /verifique seu e-mail/i,
  /confirme seu telefone/i,
  /verifique seu telefone/i,
]

const LOGIN_PATH = /(^|\/)(login|signin|session|autenticacao|entrar)(?:\/|$)/i

const LOGIN_TEXT = [
  /entre ou crie uma conta/i,
  /faça login/i,
  /faca login/i,
  /login para continuar/i,
  /acesso ao seu perfil/i,
  /informe sua senha/i,
  /esqueci minha senha/i,
  /autentica/i,
  /não é possível acessar sem/i,
  /você precisa fazer login/i,
]

const CAPTCHA_PATH = /(^|\/)(?:verify|captcha|traffic|challenge)(?:\/|$)/i
const CAPTCHA_URL_PARAMS =
  /(?:^|[?&])(?:anti_bot_tracking_id|recaptcha|hcaptcha|turnstile|scene=crawler_item)/i
const CAPTCHA_TEXT = [
  /verificação falhou/i,
  /tente novamente em alguns minutos/i,
  /verifique que você não é um robô/i,
  /prove that you are not a robot/i,
  /just a moment/i,
]
const CAPTCHA_MARKUP =
  /<(?:iframe|div)[^>]+(?:recaptcha|hcaptcha|turnstile|captcha)/i

function hasLoginForm(html: string): boolean {
  return (
    /<form[^>]+(?:login|signin|entrar|auth)/i.test(html) ||
    /<input[^>]+(?:type=["']?(?:password|email|text)[^>]*name=["']?(?:password|senha|email|login|usuario|user)[^>]*>)/i.test(
      html,
    ) ||
    /<input[^>]+name=["']?(?:password|senha|email|login|usuario|user)[^>]*>/i.test(
      html,
    )
  )
}

export function looksLikeCaptcha(html: string, finalUrl: string): boolean {
  let url: URL | null = null

  try {
    url = new URL(finalUrl)
  } catch {
    url = null
  }

  if (url) {
    if (CAPTCHA_PATH.test(url.pathname)) return true
    if (CAPTCHA_URL_PARAMS.test(url.search)) return true
  }

  if (CAPTCHA_MARKUP.test(html)) return true

  const text = textFromHtml(html)

  return CAPTCHA_TEXT.some((pattern) => pattern.test(text))
}

function looksLikeLogin(html: string, finalUrl: string): boolean {
  let url: URL | null = null

  try {
    url = new URL(finalUrl)
  } catch {
    url = null
  }

  if (url && LOGIN_PATH.test(url.pathname)) return true

  return LOGIN_TEXT.some((pattern) => pattern.test(textFromHtml(html)))
}

export function isVerificationPage(html: string, finalUrl: string): boolean {
  let url: URL | null = null

  try {
    url = new URL(finalUrl)
  } catch {
    url = null
  }

  if (url) {
    if (ACCOUNT_VERIFICATION_PATH.test(url.pathname)) return true

    if (
      VERIFICATION_PATH_WITH_GO.test(url.pathname) &&
      url.searchParams.has('go')
    ) {
      return true
    }
  }

  const text = textFromHtml(html)

  return (
    VERIFICATION_TEXT.some((pattern) => pattern.test(text)) ||
    looksLikeLogin(html, finalUrl)
  )
}

const BLOCKED_TEXT = [
  /captcha/i,
  /recadastro/i,
  /acesso negado/i,
  /não foi possível acessar/i,
  /too many requests/i,
  /just a moment/i,
]
const BLOCKED_MARKUP =
  /<(?:iframe|div)[^>]+(?:captcha|recaptcha|hcaptcha|turnstile)/i

const CHALLENGE_TEXT = [
  /confirme sua conta/i,
  /verifique sua conta/i,
  /complete a verificação/i,
  /faça a verificação/i,
]

function textFromHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function looksLikeBlocked(html: string, finalUrl: string): boolean {
  if (CAPTCHA_PATH.test(finalUrl) || CAPTCHA_URL_PARAMS.test(finalUrl)) {
    return true
  }

  if (BLOCKED_MARKUP.test(html)) return true

  const text = textFromHtml(html)

  return BLOCKED_TEXT.some((pattern) => pattern.test(text))
}

export function looksLikeChallengePage(
  html: string,
  finalUrl: string,
): boolean {
  return (
    looksLikeCaptcha(html, finalUrl) ||
    isVerificationPage(html, finalUrl) ||
    CHALLENGE_TEXT.some((pattern) => pattern.test(textFromHtml(html)))
  )
}

export type PageKind = 'product' | 'login' | 'captcha' | 'blocked' | 'unknown'

export interface PageClassification {
  kind: PageKind
}

export function classifyPage(
  html: string,
  finalUrl: string,
): PageClassification {
  if (looksLikeCaptcha(html, finalUrl) && !hasLoginForm(html)) {
    return { kind: 'captcha' }
  }

  if (isVerificationPage(html, finalUrl)) {
    return { kind: 'login' }
  }

  if (looksLikeLogin(html, finalUrl) || hasLoginForm(html)) {
    return { kind: 'login' }
  }

  if (looksLikeBlocked(html, finalUrl)) return { kind: 'blocked' }

  return { kind: 'unknown' }
}