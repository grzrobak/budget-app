import type { Category, Entry, ExpenseCategory, IncomeCategory, Month, PaymentMethod, TrackerCategory } from './types'

export type SectionId = 'income' | 'regular' | 'savings' | 'business'

export const SECTION_LABELS: Record<SectionId, string> = {
  income: 'Przychody',
  regular: 'Wydatki zwykłe',
  savings: 'Oszczędności',
  business: 'Działalność',
}

const SECTION_ORDER: SectionId[] = ['income', 'regular', 'savings', 'business']

export type BudgetCategory = ExpenseCategory | IncomeCategory

export interface MonthRow<C extends Category = BudgetCategory> {
  entry: Entry
  category: C
}

export type TrackerRow = MonthRow<TrackerCategory>

export interface MonthSection {
  id: SectionId
  label: string
  rows: MonthRow[]
}

export function sectionOf(category: BudgetCategory): SectionId {
  return category.kind === 'income' ? 'income' : category.group
}

/** Grupy wszystkich kategorii: sekcje listy + salda (trackery). */
export type GroupId = SectionId | 'tracker'

export const GROUP_LABELS: Record<GroupId, string> = { ...SECTION_LABELS, tracker: 'Salda' }

export const GROUP_ORDER: GroupId[] = [...SECTION_ORDER, 'tracker']

export const groupOf = (c: Category): GroupId => (c.kind === 'tracker' ? 'tracker' : sectionOf(c))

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

/** Kategorie, które można dodać w danym miesiącu: niezarchiwizowane, bez wpisu w tym miesiącu (także salda). */
export function addableCategories(
  categories: readonly Category[],
  entries: readonly Entry[],
  year: number,
  month: Month,
): Category[] {
  const used = new Set(entries.filter((e) => e.year === year && e.month === month).map((e) => e.categoryId))
  return categories.filter((c) => !c.archived && !used.has(c.id)).sort((a, b) => a.order - b.order)
}

/** Salda (trackery) miesiąca w kolejności kategorii. Nie wpływają na podsumowania. */
export function trackerRows(
  entries: readonly Entry[],
  categories: readonly Category[],
  year: number,
  month: Month,
): TrackerRow[] {
  const cats = new Map(categories.map((c) => [c.id, c]))
  const rows: TrackerRow[] = []
  for (const entry of entries) {
    if (entry.year !== year || entry.month !== month) continue
    const category = cats.get(entry.categoryId)
    if (category?.kind === 'tracker') rows.push({ entry, category })
  }
  return rows.sort((a, b) => a.category.order - b.category.order)
}

/** Niezapłacone wydatki miesiąca opłacane zleceniem stałym – do „Odhacz zlecenia” (bez przychodów i sald). */
export function standingOrdersToMark(
  entries: readonly Entry[],
  categories: readonly Category[],
  year: number,
  month: Month,
): Entry[] {
  const kinds = new Map(categories.map((c) => [c.id, c.kind]))
  return entries.filter(
    (e) =>
      e.year === year &&
      e.month === month &&
      !e.paid &&
      e.method === 'standing_order' &&
      kinds.get(e.categoryId) === 'expense',
  )
}

/**
 * Co przywrócić przy „Cofnij” po operacji zbiorczej.
 * `before` – wpisy sprzed operacji, `after` – zapisane przez operację, `current` – stan teraz.
 * Przywracamy tylko wpisy, których `updatedAt` się nie zmienił od operacji; zmienione albo usunięte pomijamy.
 */
export function undoableEntries(
  before: readonly Entry[],
  after: readonly Entry[],
  current: readonly Entry[],
): { restore: Entry[]; skipped: number } {
  const savedAt = new Map(after.map((e) => [e.id, e.updatedAt]))
  const now = new Map(current.map((e) => [e.id, e]))
  const restore: Entry[] = []
  let skipped = 0
  for (const prev of before) {
    const cur = now.get(prev.id)
    if (cur && savedAt.has(prev.id) && cur.updatedAt === savedAt.get(prev.id)) restore.push(prev)
    else skipped++
  }
  return { restore, skipped }
}

/** Sposób płatności nowego wpisu: dziedziczony z ostatniego wpisu tej kategorii (jeśli był). */
export function inheritedMethod(lastEntry: Pick<Entry, 'method'> | undefined): PaymentMethod | null {
  return lastEntry?.method ?? null
}

/** Polska odmiana po liczbie: 1 zlecenie, 2 zlecenia, 5 zleceń, 22 zlecenia, 12 zleceń. */
export function pluralPl(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n)
  if (abs === 1) return one
  const lastDigit = abs % 10
  const lastTwo = abs % 100
  return lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14) ? few : many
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
