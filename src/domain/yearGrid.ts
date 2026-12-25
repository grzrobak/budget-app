import { groupIntoSections, type SectionInfo } from './groups'
import type { Grosze } from './money'
import type { Category, Entry, Group } from './types'
import { deviation, monthlyTotals, usualStats } from './usual'

export interface YearGridRow {
  category: Category
  /** Wpisy miesięcy; indeks 0 = styczeń, `undefined` = pusta komórka. */
  cells: (Entry | undefined)[]
  /** Suma roczna; `null` dla sald (suma wartości salda nie ma sensu). */
  total: Grosze | null
  /** Suma z poprzedniego roku; `null` dla sald. */
  previousTotal: Grosze | null
}

export interface YearGridMonth {
  total: Grosze
  /** „Zwykle" – średnia z 12 miesięcy przed tym miesiącem. */
  usual: Grosze
  deviates: boolean
}

export interface YearGridSection extends SectionInfo {
  rows: YearGridRow[]
  /** Sumy sekcji w miesiącach i za rok; `null` dla sald. */
  monthTotals: Grosze[] | null
  total: Grosze | null
  previousTotal: Grosze | null
  /** „Zwykle" i odchylenie miesiąca dla wydatków; `null` dla przychodów i sald. */
  months: YearGridMonth[] | null
}

/**
 * Tabela roku jak w arkuszu: Przychody, wydatki wg grup prezentacji, Salda; 12 miesięcy i suma roczna,
 * z sumą każdej sekcji i kolumną poprzedniego roku. Widoczne kategorie:
 * - każda z jakimkolwiek wpisem w tym roku (także zarchiwizowana – to historia, bez wyróżnienia),
 * - niezarchiwizowane bez wpisów – tylko w roku bieżącym i przyszłych (do planowania).
 * Sekcje (grupy) bez widocznych kategorii są pomijane.
 * `previousEntries` (poprzedni rok) dają kolumnę porównania i „zwykle" dla stycznia.
 */
export function yearGrid(
  categories: readonly Category[],
  groups: readonly Group[],
  entries: readonly Entry[],
  year: number,
  currentYear: number,
  previousEntries: readonly Entry[] = [],
): YearGridSection[] {
  const byCategory = new Map<string, (Entry | undefined)[]>()
  for (const e of entries) {
    if (e.year !== year) continue
    const cells = byCategory.get(e.categoryId) ?? Array.from({ length: 12 }, () => undefined)
    cells[e.month - 1] = e
    byCategory.set(e.categoryId, cells)
  }

  const previousByCategory = new Map<string, Grosze>()
  for (const e of previousEntries) {
    if (e.year !== year - 1) continue
    previousByCategory.set(e.categoryId, (previousByCategory.get(e.categoryId) ?? 0) + e.amount)
  }

  const rows: YearGridRow[] = []
  for (const category of [...categories].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'pl'))) {
    const cells = byCategory.get(category.id)
    if (!cells && (category.archived || year < currentYear)) continue
    const filled = cells ?? Array.from({ length: 12 }, () => undefined)
    const total = category.kind === 'tracker' ? null : filled.reduce((sum, e) => sum + (e?.amount ?? 0), 0)
    const previousTotal = category.kind === 'tracker' ? null : (previousByCategory.get(category.id) ?? 0)
    rows.push({ category, cells: filled, total, previousTotal })
  }

  const history = [...previousEntries, ...entries]
  return groupIntoSections(rows, (r) => r.category, groups).map(({ items, ...section }) => {
    const ids = new Set(items.map((r) => r.category.id))
    const mine = history.filter((e) => ids.has(e.categoryId))
    if (section.kind === 'tracker') {
      return { ...section, rows: items, monthTotals: null, total: null, previousTotal: null, months: null }
    }
    const monthTotals = Array.from({ length: 12 }, (_, m) =>
      items.reduce((sum, r) => sum + (r.cells[m]?.amount ?? 0), 0),
    )
    const total = monthTotals.reduce((a, b) => a + b, 0)
    const previousTotal = mine.filter((e) => e.year === year - 1).reduce((sum, e) => sum + e.amount, 0)
    // Odchylenia liczymy dla wydatków – dla przychodów „powyżej zwykle" nie jest ostrzeżeniem.
    const months =
      section.kind === 'expense'
        ? monthTotals.map((monthTotal, i) => {
            const usual = usualStats(monthlyTotals(mine, { year, month: i + 1 })).average
            return { total: monthTotal, usual, deviates: deviation(monthTotal, usual).deviates }
          })
        : null
    return { ...section, rows: items, monthTotals, total, previousTotal, months }
  })
}

export interface UnusualItem {
  entry: Entry
  category: Category
  /** Średnia z 12 miesięcy przed wpisem. */
  usual: Grosze
  /** O ile wpis przewyższa „zwykle". */
  excess: Grosze
}

/**
 * „Co było nietypowe": wydatki roku powyżej odchylenia (>1,3 × zwykle i ≥300 zł)
 * względem 12 miesięcy przed wpisem. Bez oszczędności i nadpłat. Notatka wpisu jest pokazywana przy pozycji.
 */
export function unusualEntries(
  entries: readonly Entry[],
  categories: readonly Category[],
  previousEntries: readonly Entry[],
  year: number,
): UnusualItem[] {
  const categoriesById = new Map(categories.map((c) => [c.id, c]))
  const history = [...previousEntries, ...entries]
  return entries
    .filter((e) => e.year === year)
    .flatMap((entry): UnusualItem[] => {
      const category = categoriesById.get(entry.categoryId)
      // Oszczędności i nadpłaty to świadome decyzje, nie „nietypowy koszt”.
      if (category?.kind !== 'expense' || category.accounting === 'savings') return []
      const usual = usualStats(
        monthlyTotals(
          history.filter((h) => h.categoryId === entry.categoryId),
          { year, month: entry.month },
        ),
      ).average
      const d = deviation(entry.amount, usual)
      return d.deviates ? [{ entry, category, usual, excess: d.excess }] : []
    })
    .sort((a, b) => a.entry.month - b.entry.month || a.category.name.localeCompare(b.category.name, 'pl'))
}
