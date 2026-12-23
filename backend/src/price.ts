const CURRENCY_PATTERN = /(R\$|US\$|BRL|USD|EUR|GBP|€|£|¥)/i

function detectCurrency(text: string): string | undefined {
  const upper = text.toUpperCase()

  if (upper.includes('R$') || upper.includes('BRL') || upper.includes('REAL')) {
    return 'BRL'
  }

  if (upper.includes('USD') || upper.includes('US$')) {
    return 'USD'
  }

  if (upper.includes('EUR') || upper.includes('€')) {
    return 'EUR'
  }

  if (upper.includes('GBP') || upper.includes('£')) {
    return 'GBP'
  }

  return undefined
}

function parseNumericToken(token: string, currency: string): number | null {
  const hasComma = token.includes(',')
  const hasDot = token.includes('.')
  let normalized = token

  if (hasComma && hasDot) {
    const lastComma = token.lastIndexOf(',')
    const lastDot = token.lastIndexOf('.')
    const decimalSeparator = lastComma > lastDot ? ',' : '.'
    const thousandsSeparator = decimalSeparator === ',' ? '.' : ','
    normalized = token
      .split(thousandsSeparator)
      .join('')
      .replace(decimalSeparator, '.')
  } else if (hasComma) {
    const parts = token.split(',')
    const looksLikeThousands =
      (parts.length > 2 &&
        parts.slice(1).every((part) => part.length === 3) &&
        parts[0].length <= 3) ||
      (parts.length === 2 &&
        parts[1].length === 3 &&
        (currency === 'USD' || currency === 'GBP'))

    normalized = looksLikeThousands ? parts.join('') : parts.join('.')
  } else if (hasDot) {
    const parts = token.split('.')
    const looksLikeThousands =
      parts.length > 2 ||
      (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3)

    normalized = looksLikeThousands ? parts.join('') : token
  }

  const number = Number(normalized)
  return Number.isFinite(number) ? number : null
}

export function parsePrice(
  value: unknown,
  fallbackCurrency = 'BRL',
): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null
  }

  if (typeof value !== 'string') {
    return null
  }

  const text = value.replace(/\u00a0/g, ' ').trim()
  if (!text) {
    return null
  }

  if (/^\s*(?:(?:R\$|USD|BRL|EUR|GBP|US\$)\s*)?-\s*[\d.,]/i.test(text)) {
    return null
  }

  const currency = detectCurrency(text) ?? fallbackCurrency
  const currencyMatch = text.match(CURRENCY_PATTERN)
  const source =
    currencyMatch && currencyMatch.index !== undefined
      ? text.slice(currencyMatch.index)
      : text
  const withoutCurrency = source.replace(CURRENCY_PATTERN, ' ')

  const matches = [
    ...withoutCurrency.matchAll(
      /(?<![\d.,])(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)(?![\d.,])/g,
    ),
  ]

  if (matches.length === 0) {
    return null
  }

  const candidates = matches
    .map((match) => parseNumericToken(match[1], currency))
    .filter((number): number is number => number !== null && number >= 0)

  if (candidates.length === 0) {
    return null
  }

  const leadingInstallmentMatch = text.match(
    /^(?:R\$\s*)?(\d{1,2})\s*x(?:\s+de)?\s+(.+)$/i,
  )
  if (leadingInstallmentMatch) {
    const price = parsePrice(leadingInstallmentMatch[2], currency)
    if (price !== null) {
      return price
    }
  }

  const installmentMatch = text.match(/^\s*(\d{1,2})\s*x/i)
  if (installmentMatch && matches.length > 1) {
    const installmentTextMatches = [
      ...text.matchAll(
        /(?<![\d.,])(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)(?![\d.,])/g,
      ),
    ]
    const afterInstallment = installmentTextMatches.find(
      (match) => match.index >= installmentMatch.index + installmentMatch[0].length,
    )
    const installmentPrice = afterInstallment
      ? parseNumericToken(afterInstallment[1], currency)
      : null

    if (installmentPrice !== null && installmentPrice >= 0) {
      return installmentPrice
    }
  }

  return candidates[0]
}