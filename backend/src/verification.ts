const ACCOUNT_VERIFICATION_PATH =
  /(?:^|\/)(?:gz\/)?account-verification(?:\/|$)/i

const VERIFICATION_PATH_WITH_GO = /\/verificacao(?:\/|$)/i

const VERIFICATION_TEXT = [
  /acesse sua conta/i,
  /faça login para continuar/i,
  /login para continuar/i,
  /verifique sua conta para (?:continuar|acessar)/i,
]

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

  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

  return VERIFICATION_TEXT.some((pattern) => pattern.test(text))
}