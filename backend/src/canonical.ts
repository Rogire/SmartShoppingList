import { canonicalizeUrl as canonicalizeUrlObject } from './sites.ts'
import type { CanonicalUrl } from '../types/types.ts'

export function canonicalizeUrl(value: URL | string): CanonicalUrl {
  const url = typeof value === 'string' ? new URL(value) : value
  const canonical = canonicalizeUrlObject(url)

  return {
    url: canonical.url,
    site: canonical.site,
    sourceId: canonical.sourceId,
  }
}