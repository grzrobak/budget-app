import type { Grosze } from './money'
import type { Category, Entry, Group, Id, Month } from './types'
import { deviation, monthlyTotals, usualStats, type Deviation, type UsualStats } from './usual'
import { monthOrdinal } from './yearMonth'

export interface GroupSpending {
  id: Id
  label: string
  color: string | null
  /** Suma wydatków grupy w miesiącu. */
  total: Grosze
  /** „Zwykle" z 12 poprzednich miesięcy. */
  usual: UsualStats
  deviation: Deviation
  /** Skala pasków: największa wartość wśród grup (kwota albo „zwykle"). */
  scale: Grosze
  /** Pozycje z prawdopodobnie zakończoną ratą (zerowa kwota po dodatniej historii). */
  finished: Category[]
}

/**
 * Pozycje, które w tym miesiącu mają zerową kwotę, a wcześniej (12 miesięcy) płaciły dodatnio –
 * prawdopodobnie zakończona rata. To podpowiedź, nie fakt.
 */
export function finishedInstallments(
  entries: readonly Entry[],
  categories: readonly Category[],
  year: number,
  month: Month,
): Category[] {
  const current = new Map(
    entries.filter((e) => e.year === year && e.month === month).map((e) => [e.categoryId, e]),
  )
  const end = monthOrdinal({ year, month })
  return categories.filter((category) => {
    if (category.kind !== 'expense') return false
    const entry = current.get(category.id)
    if (!entry || entry.amount !== 0) return false
    return entries.some(
      (e) =>
        e.categoryId === category.id &&
        e.amount > 0 &&
        monthOrdinal(e) < end &&
        monthOrdinal(e) >= end - 12,
    )
  })
}

/**
 * Wydatki miesiąca wg grup prezentacji z paskiem i „zwykle" (średnia z 12 poprzednich miesięcy).
 * `entries` powinno zawierać też poprzedni rok – inaczej „zwykle" nie ma pełnej historii.
 * Grupy bez wpisów w miesiącu są pomijane.
 */
export function groupSpending(
  entries: readonly Entry[],
  categories: readonly Category[],
  groups: readonly Group[],
  year: number,
  month: Month,
): GroupSpending[] {
  const categoriesById = new Map(categories.map((c) => [c.id, c]))
  const expenses = entries.filter((e) => categoriesById.get(e.categoryId)?.kind === 'expense')
  const finished = finishedInstallments(entries, categories, year, month)
  const rows = [...groups]
    .sort((a, b) => a.order - b.order)
    .flatMap((group): Omit<GroupSpending, 'scale'>[] => {
      const memberIds = new Set(
        categories.filter((c) => c.kind === 'expense' && c.groupId === group.id).map((c) => c.id),
      )
      const mine = expenses.filter((e) => memberIds.has(e.categoryId))
      const monthEntries = mine.filter((e) => e.year === year && e.month === month)
      if (monthEntries.length === 0) return []
      const total = monthEntries.reduce((sum, e) => sum + e.amount, 0)
      const usual = usualStats(monthlyTotals(mine, { year, month }))
      return [
        {
          id: group.id,
          label: group.name,
          color: group.color,
          total,
          usual,
          deviation: deviation(total, usual.average),
          finished: finished.filter((c) => c.kind === 'expense' && c.groupId === group.id),
        },
      ]
    })
  const scale = Math.max(1, ...rows.flatMap((r) => [Math.abs(r.total), Math.abs(r.usual.average)]))
  return rows.map((row) => ({ ...row, scale }))
}

export interface PaymentRow {
  entry: Entry
  category: Category
  usual: UsualStats
  deviation: Deviation
}

/**
 * „Do zapłaty ręcznie": niezapłacone wydatki miesiąca, które nie są zleceniem stałym
 * (sposób „ręcznie" albo jeszcze nieustalony). Z „zwykle" i ostrzeżeniem o odchyleniu.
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
    .filter((e) => e.year === year && e.month === month && !e.paid)
    .flatMap((entry): PaymentRow[] => {
      const category = categoriesById.get(entry.categoryId)
      if (!category || category.kind !== 'expense' || entry.method === 'standing_order') return []
      const usual = usualStats(monthlyTotals(history.filter((e) => e.categoryId === entry.categoryId), { year, month }))
      return [{ entry, category, usual, deviation: deviation(entry.amount, usual.average) }]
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
    .filter((e) => e.year === year && e.month === month && e.method === 'standing_order')
    .flatMap((entry) => {
      const category = categoriesById.get(entry.categoryId)
      return category?.kind === 'expense' ? [{ entry, category }] : []
    })
  const total = rows.reduce((sum, r) => sum + r.entry.amount, 0)
  const unpaid = rows.filter((r) => !r.entry.paid).reduce((sum, r) => sum + r.entry.amount, 0)
  return { rows, total, unpaid, allPaid: rows.every((r) => r.entry.paid) }
}
