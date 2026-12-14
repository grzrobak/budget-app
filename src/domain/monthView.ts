import type { Category, Entry, ExpenseCategory, IncomeCategory, Month, PaymentMethod } from './types'

export type SectionId = 'income' | 'regular' | 'savings' | 'business'

export const SECTION_LABELS: Record<SectionId, string> = {
  income: 'Przychody',
  regular: 'Wydatki zwykłe',
  savings: 'Oszczędności',
  business: 'Działalność',
}

const SECTION_ORDER: SectionId[] = ['income', 'regular', 'savings', 'business']

export type BudgetCategory = ExpenseCategory | IncomeCategory

export interface MonthRow {
  entry: Entry
  category: BudgetCategory
}

export interface MonthSection {
  id: SectionId
  label: string
  rows: MonthRow[]
}

export function sectionOf(category: BudgetCategory): SectionId {
  return category.kind === 'income' ? 'income' : category.group
}

/**
 * Wpisy miesiąca w sekcjach: Przychody, Wydatki zwykłe, Oszczędności, Działalność.
 * W każdej sekcji najpierw niezapłacone, potem zapłacone; w obrębie – kolejność kategorii.
 * Trackery i wpisy nieznanych kategorii są pomijane. Puste sekcje nie są zwracane.
 */
export function monthSections(
  entries: readonly Entry[],
  categories: readonly Category[],
  year: number,
  month: Month,
): MonthSection[] {
  const cats = new Map(categories.map((c) => [c.id, c]))
  const bySection = new Map<SectionId, MonthRow[]>()

  for (const entry of entries) {
    if (entry.year !== year || entry.month !== month) continue
    const category = cats.get(entry.categoryId)
    if (!category || category.kind === 'tracker') continue
    const id = sectionOf(category)
    const rows = bySection.get(id) ?? []
    rows.push({ entry, category })
    bySection.set(id, rows)
  }

  return SECTION_ORDER.filter((id) => bySection.has(id)).map((id) => ({
    id,
    label: SECTION_LABELS[id],
    rows: bySection
      .get(id)!
      .sort(
        (a, b) =>
          Number(a.entry.paid) - Number(b.entry.paid) ||
          a.category.order - b.category.order ||
          a.category.name.localeCompare(b.category.name, 'pl'),
      ),
  }))
}

/** Kategorie, które można dodać w danym miesiącu: przychody i wydatki bez wpisu w tym miesiącu, niezarchiwizowane. */
export function addableCategories(
  categories: readonly Category[],
  entries: readonly Entry[],
  year: number,
  month: Month,
): BudgetCategory[] {
  const used = new Set(entries.filter((e) => e.year === year && e.month === month).map((e) => e.categoryId))
  return categories
    .filter((c): c is BudgetCategory => c.kind !== 'tracker' && !c.archived && !used.has(c.id))
    .sort((a, b) => a.order - b.order)
}

/**
 * Przełączenie „zapłacone” jednym dotknięciem.
 * Odhaczenie bez ustalonego sposobu = ręcznie (jak „x” w arkuszu); sposób zostaje przy odznaczeniu,
 * żeby zlecenie stałe nadal było widać w niezapłaconych.
 */
export function togglePaid(entry: Pick<Entry, 'paid' | 'method'>): { paid: boolean; method: PaymentMethod | null } {
  if (entry.paid) return { paid: false, method: entry.method }
  return { paid: true, method: entry.method ?? 'manual' }
}

/** Poprzedni / następny miesiąc. */
export function shiftMonth(year: number, month: Month, delta: number): { year: number; month: Month } {
  const index = year * 12 + (month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

export const MONTH_NAMES = [
  'styczeń',
  'luty',
  'marzec',
  'kwiecień',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpień',
  'wrzesień',
  'październik',
  'listopad',
  'grudzień',
]
