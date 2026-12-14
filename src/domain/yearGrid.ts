import type { Grosze } from './money'
import { GROUP_LABELS, GROUP_ORDER, groupOf, type GroupId } from './monthView'
import type { Category, Entry } from './types'

export interface YearGridRow {
  category: Category
  /** Wpisy miesięcy; indeks 0 = styczeń, `undefined` = pusta komórka. */
  cells: (Entry | undefined)[]
  /** Suma roczna; `null` dla sald (suma wartości salda nie ma sensu). */
  total: Grosze | null
}

export interface YearGridSection {
  id: GroupId
  label: string
  rows: YearGridRow[]
}

/**
 * Tabela roku jak w arkuszu: kategorie w grupach (przychody, wydatki zwykłe, oszczędności, działalność, salda),
 * 12 miesięcy i suma roczna. Pokazujemy kategorie niezarchiwizowane oraz zarchiwizowane, które mają wpisy w tym roku.
 */
export function yearGrid(categories: readonly Category[], entries: readonly Entry[], year: number): YearGridSection[] {
  const byCategory = new Map<string, (Entry | undefined)[]>()
  for (const e of entries) {
    if (e.year !== year) continue
    const cells = byCategory.get(e.categoryId) ?? Array.from({ length: 12 }, () => undefined)
    cells[e.month - 1] = e
    byCategory.set(e.categoryId, cells)
  }

  const sections = new Map<GroupId, YearGridRow[]>()
  for (const category of [...categories].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'pl'))) {
    const cells = byCategory.get(category.id)
    if (category.archived && !cells) continue
    const filled = cells ?? Array.from({ length: 12 }, () => undefined)
    const total = category.kind === 'tracker' ? null : filled.reduce((sum, e) => sum + (e?.amount ?? 0), 0)
    const id = groupOf(category)
    const rows = sections.get(id) ?? []
    rows.push({ category, cells: filled, total })
    sections.set(id, rows)
  }

  return GROUP_ORDER.filter((id) => sections.has(id)).map((id) => ({ id, label: GROUP_LABELS[id], rows: sections.get(id)! }))
}
