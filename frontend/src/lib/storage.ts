import { seedLists } from '../data/seed'
import type { ShoppingList } from '../types/types'

const STORAGE_KEY = 'smartshoppinglist:lists:v1'

export function loadLists(): ShoppingList[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return seedLists()

    const parsed = JSON.parse(raw) as ShoppingList[]
    if (!Array.isArray(parsed)) return seedLists()

    return parsed.filter(
      (list) =>
        typeof list?.id === 'string' &&
        typeof list?.title === 'string' &&
        Array.isArray(list.items),
    )
  } catch {
    return seedLists()
  }
}

export function saveLists(lists: ShoppingList[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(lists))
  } catch {
    // Storage can be unavailable (private mode / quota); the app keeps working in memory.
  }
}

export function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2)}`
}