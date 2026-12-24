import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

import type { ExtractionStrategy, Marketplace } from '../types/types.ts'
import { detectSite } from './sites.ts'

/**
 * Política de extração por site.
 *
 * A ordem da cascata não é mais fixa: ela depende do histórico real de
 * sucesso/falha de cada marketplace, medido em runtime (telemetria).
 *
 * - `static-first`: HTTP estático (JSON-LD/meta) tenta primeiro; o navegador
 *   headless só é acionado como fallback. Vale para sites que entregam preço
 *   no HTML inicial (ex.: Amazon).
 * - `browser-first`: o navegador renderizado é a via principal e o HTTP
 *   estático vira apenas fallback final. Vale para SPA/JS-gated (Mercado
 *   Livre, Shopee, AliExpress), onde a extração puramente HTTP falhou nos
 *   testes.
 *
 * A telemetria pode inverter a preferência aprendida: se um site marcado
 * como `static-first` acumular falhas de parsing no HTML estático, a política
 * passa a usar o navegador primeiro automaticamente — sem ferramentas pagas,
 * apenas reordenando as vias locais já existentes.
 */

export const POLICY_DEFAULTS: Record<Marketplace | 'generic', ExtractionStrategy> = {
  // ML entrega o anúncio via JavaScript; o fetch estático sempre falhou.
  mercadolivre: 'browser-first',
  shopee: 'browser-first',
  aliexpress: 'browser-first',
  // Amazon embute JSON-LD/meta no HTML inicial com boa frequência.
  amazon: 'static-first',
  generic: 'static-first',
}

const STATIC_RELIABILITY_THRESHOLD = 0.4
const MIN_SAMPLES_TO_INVERT = 5

export interface SiteStats {
  staticAttempts: number
  staticSuccesses: number
  browserAttempts: number
  browserSuccesses: number
  authAttempts: number
  authSuccesses: number
}

export type TelemetryMap = Record<string, SiteStats>

const emptyStats = (): SiteStats => ({
  staticAttempts: 0,
  staticSuccesses: 0,
  browserAttempts: 0,
  browserSuccesses: 0,
  authAttempts: 0,
  authSuccesses: 0,
})

export function siteKey(url: URL | string): string {
  try {
    const parsed = typeof url === 'string' ? new URL(url) : url
    return detectSite(parsed) ?? 'generic'
  } catch {
    return 'generic'
  }
}

/**
 * Estratégia efetiva para a URL: default por site, com inversão aprendida
 * quando a telemetria mostra que a via estática é pouco confiável.
 */
export function strategyFor(
  url: URL | string,
  telemetry: TelemetryMap = {},
): ExtractionStrategy {
  const key = siteKey(url)
  const base = POLICY_DEFAULTS[key as Marketplace] ?? POLICY_DEFAULTS.generic
  const stats = telemetry[key]

  if (base === 'static-first' && stats) {
    const reliable =
      stats.staticAttempts >= MIN_SAMPLES_TO_INVERT &&
      stats.staticSuccesses / stats.staticAttempts < STATIC_RELIABILITY_THRESHOLD
    if (reliable) {
      return 'browser-first'
    }
  }

  return base
}

// ---------------------------------------------------------------------------
// Persistência da telemetria (arquivo JSON no diretório de dados do app).
// ---------------------------------------------------------------------------

const TELEMETRY_FILE = () =>
  process.env.EXTRACTION_TELEMETRY_PATH ??
  join(homedir(), '.smart-shopping-list', 'telemetry.json')

let cachedTelemetry: TelemetryMap | null = null

export function loadTelemetry(): TelemetryMap {
  if (cachedTelemetry) return cachedTelemetry

  try {
    const raw = readFileSync(TELEMETRY_FILE(), 'utf8')
    const parsed = JSON.parse(raw) as TelemetryMap
    cachedTelemetry = parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    cachedTelemetry = {}
  }

  return cachedTelemetry
}

export function saveTelemetry(telemetry: TelemetryMap): void {
  cachedTelemetry = telemetry
  try {
    const file = TELEMETRY_FILE()
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(telemetry, null, 2))
  } catch {
    // Telemetria é melhor esforço; nunca derruba a extração.
  }
}

export function resetTelemetryCache(): void {
  cachedTelemetry = null
}

export function recordOutcome(
  url: URL | string,
  stage: 'static' | 'browser' | 'auth',
  success: boolean,
): void {
  const telemetry = loadTelemetry()
  const key = siteKey(url)
  const stats = telemetry[key] ?? emptyStats()

  if (stage === 'static') {
    stats.staticAttempts += 1
    if (success) stats.staticSuccesses += 1
  } else if (stage === 'browser') {
    stats.browserAttempts += 1
    if (success) stats.browserSuccesses += 1
  } else {
    stats.authAttempts += 1
    if (success) stats.authSuccesses += 1
  }

  telemetry[key] = stats
  saveTelemetry(telemetry)
}

// ---------------------------------------------------------------------------
// Cache de resultados com TTL. Evita re-navegar (e re-enfrentar anti-bot)
// pelo mesmo anúncio dentro da janela de validade — a principal alavanca
// para não precisar de scraping pago/proxies.
// ---------------------------------------------------------------------------

const DEFAULT_TTL_MS = Number(process.env.EXTRACT_CACHE_TTL_MS ?? 15 * 60 * 1000)
const MAX_ENTRIES = 200

interface CacheEntry<T> {
  value: T
  expiresAt: number
}

export class TtlCache<T> {
  private entries = new Map<string, CacheEntry<T>>()

  constructor(private ttlMs: number = DEFAULT_TTL_MS) {}

  get(key: string): T | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined

    if (Date.now() > entry.expiresAt) {
      this.entries.delete(key)
      return undefined
    }

    // Recente-vai-para-o-fim (LRU simples).
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry.value
  }

  set(key: string, value: T): void {
    if (this.entries.size >= MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value
      if (oldest !== undefined) this.entries.delete(oldest)
    }
    this.entries.set(key, { value, expiresAt: Date.now() + this.ttlMs })
  }

  clear(): void {
    this.entries.clear()
  }
}

/** Chave de cache baseada na URL canônica (sem parâmetros de tracking). */
export function cacheKeyFor(url: URL | string): string {
  try {
    const parsed = typeof url === 'string' ? new URL(url) : url
    return `${siteKey(parsed)}|${parsed.href.replace(/[?#].*$/, '')}`
  } catch {
    return String(url)
  }
}
