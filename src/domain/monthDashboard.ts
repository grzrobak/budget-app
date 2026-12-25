import type { Grosze } from './money'
import type { Accounting, Category, Entry, Month } from './types'
import { deviation, monthlyTotals, usualStats, type Deviation, type UsualStats } from './usual'

export interface PaymentRow {
  entry: Entry
  category: Category
  usual: UsualStats
  deviation: Deviation
}

/** Oszczędności i nadpłaty to świadome decyzje – bez ostrzeżenia „więcej niż zwykle”. */
const rowDeviation = (amount: Grosze, usual: Grosze, accounting: Accounting): Deviation =>
  accounting === 'savings' ? { deviates: false, excess: 0, ratio: 0 } : deviation(amount, usual)

/**
 * „Do zapłaty ręcznie": niezapłacone wydatki miesiąca, które nie są zleceniem stałym
 * (sposób „ręcznie" albo jeszcze nieustalony), bez pozycji z kwotą 0 (koniec wpłat). Z „zwykle" i ostrzeżeniem o odchyleniu.
 */
export function manualRows(
  entries: readonly Entry[],
  categories: readonly Category[],
  history: readonly Entry[],
  year: number,
  month: Month,
): PaymentRow[] {
  const categoriesById = new Map(categories.map((c) => [c.id, c]))
  return entries
    .filter((e) => e.year === year && e.month === month && !e.paid && e.amount !== 0)
    .flatMap((entry): PaymentRow[] => {
      const category = categoriesById.get(entry.categoryId)
      if (!category || category.kind !== 'expense' || entry.method === 'standing_order') return []
      const usual = usualStats(monthlyTotals(history.filter((e) => e.categoryId === entry.categoryId), { year, month }))
      return [{ entry, category, usual, deviation: rowDeviation(entry.amount, usual.average, category.accounting) }]
    })
    .sort((a, b) => a.category.order - b.category.order || a.category.name.localeCompare(b.category.name, 'pl'))
}

export interface StandingOrderSummary {
  rows: { entry: Entry; category: Category }[]
  total: Grosze
  unpaid: Grosze
  allPaid: boolean
}

/** Wydatki miesiąca płacone zleceniem stałym – jeden zwinięty wiersz na ekranie. */
export function standingOrderSummary(
  entries: readonly Entry[],
  categories: readonly Category[],
  year: number,
  month: Month,
): StandingOrderSummary {
  const categoriesById = new Map(categories.map((c) => [c.id, c]))
  const rows = entries
    .filter((e) => e.year === year && e.month === month && e.method === 'standing_order' && e.amount !== 0)
    .flatMap((entry) => {
      const category = categoriesById.get(entry.categoryId)
      return category?.kind === 'expense' ? [{ entry, category }] : []
    })
  const total = rows.reduce((sum, r) => sum + r.entry.amount, 0)
  const unpaid = rows.filter((r) => !r.entry.paid).reduce((sum, r) => sum + r.entry.amount, 0)
  return { rows, total, unpaid, allPaid: rows.every((r) => r.entry.paid) }
}
