import type { Grosze } from './money'
import type { Entry, YearMonth } from './types'
import { monthOrdinal } from './yearMonth'

/** Ile miesięcy wstecz bierze „zwykle”. */
export const USUAL_MONTHS = 12
/** Próg odchylenia: wartość powyżej 1,3 × „zwykle”… */
export const DEVIATION_FACTOR = 1.3
/** …i różnica co najmniej 300 zł. */
export const DEVIATION_MIN_DIFFERENCE: Grosze = 300_00

export interface UsualStats {
  /** Średnia z miesięcy z danymi (zaokrąglona do grosza). */
  average: Grosze
  min: Grosze
  max: Grosze
  /** Ile miesięcy z danymi weszło do statystyk. */
  months: number
}

/**
 * „Zwykle” dla grupy albo pozycji: średnia, min i max z podanej historii miesięcy.
 * `null` oznacza miesiąc bez danych (np. brak wpisu) – takie miesiące są pomijane.
 * Pusta historia → same zera.
 */
export function usualStats(values: readonly (Grosze | null)[]): UsualStats {
  const present = values.filter((v): v is Grosze => v !== null)
  if (present.length === 0) return { average: 0, min: 0, max: 0, months: 0 }
  const sum = present.reduce((a, b) => a + b, 0)
  return {
    average: Math.round(sum / present.length),
    min: Math.min(...present),
    max: Math.max(...present),
    months: present.length,
  }
}

/**
 * Sumy miesięczne z `count` miesięcy przed `before` (bez `before`), w porządku chronologicznym.
 * Miesiąc bez wpisów to `null` – odróżniamy „brak danych” od zera (np. zwrotu do zera).
 * Wpisy spoza zakresu są pomijane.
 */
export function monthlyTotals(
  entries: readonly Pick<Entry, 'year' | 'month' | 'amount'>[],
  before: YearMonth,
  count = USUAL_MONTHS,
): (Grosze | null)[] {
  const end = monthOrdinal(before)
  const sums = new Map<number, Grosze>()
  for (const entry of entries) {
    const ordinal = monthOrdinal(entry)
    if (ordinal >= end || ordinal < end - count) continue
    sums.set(ordinal, (sums.get(ordinal) ?? 0) + entry.amount)
  }
  const result: (Grosze | null)[] = []
  for (let ordinal = end - count; ordinal < end; ordinal++) {
    result.push(sums.get(ordinal) ?? null)
  }
  return result
}

export interface Deviation {
  deviates: boolean
  /** O ile wartość przewyższa „zwykle” (0, gdy brak odchylenia). */
  excess: Grosze
  /** Wartość / „zwykle”; 0, gdy „zwykle” = 0. */
  ratio: number
}

/**
 * Odchylenie w górę: wartość > 1,3 × „zwykle” ORAZ różnica ≥ 300 zł.
 * Przy „zwykle” = 0 (brak historii) każda wartość ≥ 300 zł jest odchyleniem.
 */
export function deviation(value: Grosze, usual: Grosze): Deviation {
  const excess = value - usual
  const deviates = value > usual * DEVIATION_FACTOR && excess >= DEVIATION_MIN_DIFFERENCE
  return { deviates, excess: deviates ? excess : 0, ratio: usual === 0 ? 0 : value / usual }
}
