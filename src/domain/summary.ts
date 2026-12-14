import type { Grosze } from './money'
import { incomeIncluded, type Category, type Entry, type Id, type MonthBudget } from './types'

export interface MonthSummary {
  /** Suma wszystkich wydatków. */
  koszty: Grosze
  /** Suma wydatków z grupy „zwykłe”. */
  kosztyBezOszczedzania: Grosze
  /** Przychody wliczane − wydatki z grupy „działalność”. */
  dochod: Grosze
  /** Przychody wliczane − Koszty. */
  zostaje: Grosze
  /** Kwota „budżet” na bieżące życie. */
  budzet: Grosze
  /** Zostaje − budżet. */
  nadwyzka: Grosze
}

export interface YearSummary {
  /** Podsumowania miesięcy; indeks 0 = styczeń. */
  months: MonthSummary[]
  /** Sumy roczne. */
  total: MonthSummary
}

export interface PaidBucket {
  count: number
  amount: Grosze
}

export interface PaidProgress {
  paid: PaidBucket
  unpaid: PaidBucket
}

const byId = (categories: readonly Category[]): Map<Id, Category> =>
  new Map(categories.map((c) => [c.id, c]))

/**
 * Podsumowanie jednego miesiąca. `entries` to wpisy tego miesiąca.
 * Trackery nie wpływają na wynik. Wpisy kategorii nieobecnych na liście są pomijane.
 * Przychód wlicza się do bilansu według `includeInBalance` wpisu, a gdy go nie ma – według kategorii.
 * Kategorie zarchiwizowane liczą się normalnie – archiwizacja nie zmienia historii.
 */
export function monthSummary(
  entries: readonly Entry[],
  categories: readonly Category[],
  budget: Grosze,
): MonthSummary {
  const cats = byId(categories)
  let koszty = 0
  let kosztyBezOszczedzania = 0
  let dzialalnosc = 0
  let przychodyWliczane = 0

  for (const entry of entries) {
    const category = cats.get(entry.categoryId)
    if (!category) continue
    if (category.kind === 'expense') {
      koszty += entry.amount
      if (category.accounting === 'regular') kosztyBezOszczedzania += entry.amount
      if (category.accounting === 'business') dzialalnosc += entry.amount
    } else if (category.kind === 'income') {
      if (incomeIncluded(entry, category)) przychodyWliczane += entry.amount
    }
  }

  const zostaje = przychodyWliczane - koszty
  return {
    koszty,
    kosztyBezOszczedzania,
    dochod: przychodyWliczane - dzialalnosc,
    zostaje,
    budzet: budget,
    nadwyzka: zostaje - budget,
  }
}

export const emptyMonthSummary = (): MonthSummary => ({
  koszty: 0,
  kosztyBezOszczedzania: 0,
  dochod: 0,
  zostaje: 0,
  budzet: 0,
  nadwyzka: 0,
})

/**
 * Podsumowania wszystkich miesięcy roku i sumy roczne.
 * Wpisy i budżety z innych lat są pomijane; brak budżetu w miesiącu = 0.
 */
export function yearSummary(
  year: number,
  entries: readonly Entry[],
  categories: readonly Category[],
  budgets: readonly MonthBudget[],
): YearSummary {
  const months: MonthSummary[] = []
  const total = emptyMonthSummary()
  const keys = Object.keys(total) as (keyof MonthSummary)[]

  for (let month = 1; month <= 12; month++) {
    const monthEntries = entries.filter((e) => e.year === year && e.month === month)
    const budget = budgets.find((b) => b.year === year && b.month === month)?.amount ?? 0
    const summary = monthSummary(monthEntries, categories, budget)
    months.push(summary)
    for (const key of keys) total[key] += summary[key]
  }

  return { months, total }
}

/**
 * Postęp płatności w miesiącu: liczba i kwota pozycji zapłaconych i niezapłaconych.
 * Liczą się tylko wydatki (przychody i trackery się nie „opłaca”).
 * Niezapłacony wpis z kwotą 0 to pusta komórka – nie ma czego płacić, więc jest pomijany.
 */
export function paidProgress(entries: readonly Entry[], categories: readonly Category[]): PaidProgress {
  const cats = byId(categories)
  const result: PaidProgress = { paid: { count: 0, amount: 0 }, unpaid: { count: 0, amount: 0 } }

  for (const entry of entries) {
    if (cats.get(entry.categoryId)?.kind !== 'expense') continue
    if (!entry.paid && entry.amount === 0) continue
    const bucket = entry.paid ? result.paid : result.unpaid
    bucket.count += 1
    bucket.amount += entry.amount
  }

  return result
}
