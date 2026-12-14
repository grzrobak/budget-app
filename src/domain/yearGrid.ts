import { groupIntoSections, type SectionInfo } from './groups'
import type { Grosze } from './money'
import type { Category, Entry, Group } from './types'

export interface YearGridRow {
  category: Category
  /** Wpisy miesięcy; indeks 0 = styczeń, `undefined` = pusta komórka. */
  cells: (Entry | undefined)[]
  /** Suma roczna; `null` dla sald (suma wartości salda nie ma sensu). */
  total: Grosze | null
}

export interface YearGridSection extends SectionInfo {
  rows: YearGridRow[]
  /** Sumy sekcji w miesiącach i za rok; `null` dla sald. */
  monthTotals: Grosze[] | null
  total: Grosze | null
}

/**
 * Tabela roku jak w arkuszu: Przychody, wydatki wg grup prezentacji, Salda; 12 miesięcy i suma roczna,
 * z sumą każdej sekcji. Widoczne kategorie:
 * - każda z jakimkolwiek wpisem w tym roku (także zarchiwizowana – to historia, bez wyróżnienia),
 * - niezarchiwizowane bez wpisów – tylko w roku bieżącym i przyszłych (do planowania).
 * Sekcje (grupy) bez widocznych kategorii są pomijane.
 */
export function yearGrid(
  categories: readonly Category[],
  groups: readonly Group[],
  entries: readonly Entry[],
  year: number,
  currentYear: number,
): YearGridSection[] {
  const byCategory = new Map<string, (Entry | undefined)[]>()
  for (const e of entries) {
    if (e.year !== year) continue
    const cells = byCategory.get(e.categoryId) ?? Array.from({ length: 12 }, () => undefined)
    cells[e.month - 1] = e
    byCategory.set(e.categoryId, cells)
  }

  const rows: YearGridRow[] = []
  for (const category of [...categories].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'pl'))) {
    const cells = byCategory.get(category.id)
    if (!cells && (category.archived || year < currentYear)) continue
    const filled = cells ?? Array.from({ length: 12 }, () => undefined)
    const total = category.kind === 'tracker' ? null : filled.reduce((sum, e) => sum + (e?.amount ?? 0), 0)
    rows.push({ category, cells: filled, total })
  }

  return groupIntoSections(rows, (r) => r.category, groups).map(({ items, ...section }) => {
    if (section.kind === 'tracker') return { ...section, rows: items, monthTotals: null, total: null }
    const monthTotals = Array.from({ length: 12 }, (_, m) => items.reduce((sum, r) => sum + (r.cells[m]?.amount ?? 0), 0))
    return { ...section, rows: items, monthTotals, total: monthTotals.reduce((a, b) => a + b, 0) }
  })
}
