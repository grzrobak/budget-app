import type { YearMonth } from './types'

/** Numer porządkowy miesiąca (rok × 12 + miesiąc − 1) – do porównań i przesunięć. */
export const monthOrdinal = ({ year, month }: YearMonth): number => year * 12 + (month - 1)

/** Odwrotność `monthOrdinal`. */
export const fromMonthOrdinal = (ordinal: number): YearMonth => ({
  year: Math.floor(ordinal / 12),
  month: (ordinal % 12) + 1,
})

/** −1, gdy `a` przed `b`; 0, gdy równe; 1, gdy `a` po `b`. */
export const compareYearMonth = (a: YearMonth, b: YearMonth): number => monthOrdinal(a) - monthOrdinal(b)

/** Przesuwa rok-miesiąc o `delta` miesięcy (ujemne = wstecz). */
export const shiftYearMonth = (ym: YearMonth, delta: number): YearMonth => fromMonthOrdinal(monthOrdinal(ym) + delta)
