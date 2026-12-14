import type { Grosze } from '../domain/money'
import { parsePLN } from '../domain/money'
import type { ExpenseGroup, PaymentMethod } from '../domain/types'

/** Wartość komórki po odczycie: liczba (policzona wartość formuły też), tekst albo Date. */
export type CellValue = number | string | boolean | Date | null | undefined

/** Klucz porównania nazw: bez wielkości liter, bez spacji na brzegach i wielokrotnych spacji. */
export function nameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pl')
}

/** Jak `nameKey`, ale też bez polskich znaków – do rozpoznawania etykiet sekcji („nadwyżka” = „nadwyzka”). */
export function labelKey(text: string): string {
  return nameKey(text)
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
}

/**
 * Kwota z komórki: liczba albo tekst w polskim formacie („27 755,40”).
 * `null` = pusta komórka (brak wpisu); `undefined` = niepusta, ale to nie kwota.
 */
export function parseAmountCell(value: CellValue): Grosze | null | undefined {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : undefined
  if (typeof value === 'string') {
    if (value.trim() === '') return null
    return parsePLN(value) ?? undefined
  }
  return undefined
}

export interface ParsedStatus {
  paid: boolean
  method: PaymentMethod | null
  note: string
}

// Samodzielne „x” – nie część słowa (np. „xbox”, „taxi”).
const STANDALONE_X = /(?<![\p{L}\p{N}])x(?![\p{L}\p{N}])/iu
const STANDALONE_X_ALL = new RegExp(STANDALONE_X.source, 'giu')

/**
 * Status/notatka z kolumny obok kwoty:
 * - „zlecenie” → zapłacone zleceniem stałym,
 * - samodzielne „x” (także „allegro x”, „x - karta graficzna”) → zapłacone ręcznie, reszta tekstu to notatka,
 * - inny tekst → notatka.
 */
export function parseStatus(value: CellValue): ParsedStatus {
  const text = value === null || value === undefined ? '' : String(value).trim()
  if (text.toLocaleLowerCase('pl') === 'zlecenie') return { paid: true, method: 'standing_order', note: '' }
  if (STANDALONE_X.test(text)) {
    const note = text
      .replace(STANDALONE_X_ALL, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\s+([,;:.])/g, '$1')
      .replace(/^[\s\-–—,;:.]+|[\s\-–—,;:]+$/g, '')
    return { paid: true, method: 'manual', note }
  }
  return { paid: false, method: null, note: text }
}

const SAVINGS_PREFIXES = ['nadpłata', 'oszczędności', 'konsolidacja nadpłata', 'na pekao']
const BUSINESS_PREFIXES = ['księgowa', 'działalność']

/** Grupa wydatku zgadnięta po nazwie; użytkownik może ją zmienić w podglądzie importu. */
export function guessGroup(name: string): ExpenseGroup {
  const key = nameKey(name)
  if (SAVINGS_PREFIXES.some((p) => key.startsWith(p))) return 'savings'
  if (BUSINESS_PREFIXES.some((p) => key.startsWith(p))) return 'business'
  return 'regular'
}
