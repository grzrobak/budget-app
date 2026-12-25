import type { Grosze } from './money'
import { monthSections, type MonthRow } from './monthView'
import type { SectionInfo } from './groups'
import type { Category, Entry, Group, Month } from './types'
import { deviation, monthlyTotals, usualStats } from './usual'

export interface MonthGroup extends SectionInfo {
  /** Pozycje z kwotą, w stałej kolejności (odhaczenie nie przestawia wierszy). */
  rows: MonthRow[]
  /** Pozycje z kwotą 0 – zwykle koniec wpłat; na ekranie zwinięte. */
  zeroRows: MonthRow[]
  total: Grosze
  paidCount: number
  allPaid: boolean
  /** O ile grupa jest wyżej niż zwykle (0 = bez ostrzeżenia); bez oszczędności i nadpłat. */
  excess: Grosze
}

/**
 * Lista „Wszystko” ekranu Miesiąc: przychody i grupy wydatków z sumą, stanem opłacenia i odchyleniem.
 * `entries` powinno zawierać też poprzedni rok – z niego liczy się „zwykle”.
 */
export function monthGroups(
  entries: readonly Entry[],
  categories: readonly Category[],
  groups: readonly Group[],
  year: number,
  month: Month,
): MonthGroup[] {
  return monthSections(entries, categories, groups, year, month).map(({ rows: all, ...section }) => {
    const sorted = [...all].sort(
      (a, b) => a.category.order - b.category.order || a.category.name.localeCompare(b.category.name, 'pl'),
    )
    const rows = sorted.filter((r) => r.entry.amount !== 0)
    const paidCount = rows.filter((r) => r.entry.paid).length

    let excess = 0
    if (section.kind === 'expense') {
      const costIds = new Set(
        categories
          .filter((c) => c.kind === 'expense' && c.groupId === section.id && c.accounting !== 'savings')
          .map((c) => c.id),
      )
      const costs = entries.filter((e) => costIds.has(e.categoryId))
      const usual = usualStats(monthlyTotals(costs, { year, month }))
      const current = costs.filter((e) => e.year === year && e.month === month).reduce((sum, e) => sum + e.amount, 0)
      if (usual.months > 0) excess = deviation(current, usual.average).excess
    }

    return {
      ...section,
      rows,
      zeroRows: sorted.filter((r) => r.entry.amount === 0),
      paidCount,
      allPaid: rows.length > 0 && paidCount === rows.length,
      excess,
    }
  })
}

/**
 * Wpisy, które zmieni „Zmień też kolejne” po zmianie kwoty w jednym miesiącu: późniejsze, niezapłacone wpisy
 * tej samej pozycji w tym samym roku. Wpisy z kwotą 0 (koniec wpłat) zostają, chyba że zmieniana kwota
 * też była zerem – wtedy użytkownik wznawia wpłaty.
 */
export function laterEntriesToChange(
  entries: readonly Entry[],
  changed: Pick<Entry, 'categoryId' | 'year' | 'month'>,
  previousAmount: Grosze,
  newAmount: Grosze,
): Entry[] {
  return entries.filter(
    (e) =>
      e.categoryId === changed.categoryId &&
      e.year === changed.year &&
      e.month > changed.month &&
      !e.paid &&
      e.amount !== newAmount &&
      (e.amount !== 0 || previousAmount === 0),
  )
}
