import type { Grosze } from './money'
import type { Id, Month, PlanRule, YearMonth } from './types'
import { compareYearMonth, monthOrdinal } from './yearMonth'

/** Komórka planu roku wygenerowana z reguły. */
export interface PlannedCell {
  categoryId: Id
  year: number
  month: Month
  amount: Grosze
}

type RuleShape = Pick<PlanRule, 'frequency' | 'months' | 'from' | 'to'>

/** Czy reguła obejmuje dany miesiąc (`from`/`to` włącznie). */
export function ruleCoversMonth(rule: RuleShape, ym: YearMonth): boolean {
  if (compareYearMonth(ym, rule.from) < 0) return false
  if (rule.to && compareYearMonth(ym, rule.to) > 0) return false
  switch (rule.frequency) {
    case 'monthly':
      return true
    case 'months':
      return rule.months.includes(ym.month)
    case 'once':
      return monthOrdinal(ym) === monthOrdinal(rule.from)
  }
}

/** Miesiące roku objęte regułą (rosnąco). */
export function ruleMonthsInYear(rule: RuleShape, year: number): Month[] {
  const months: Month[] = []
  for (let month = 1; month <= 12; month++) {
    if (ruleCoversMonth(rule, { year, month })) months.push(month)
  }
  return months
}

/**
 * Plan wpisów roku z reguł. Jedna komórka na (kategoria, miesiąc);
 * gdy kilka reguł obejmuje tę samą komórkę, ich kwoty się sumują.
 * Reguły usunięte (z `deletedAt`) są pomijane. Wynik posortowany po kategorii i miesiącu.
 */
export function planFromRules(rules: readonly PlanRule[], year: number): PlannedCell[] {
  const byCell = new Map<string, PlannedCell>()
  for (const rule of rules) {
    if (rule.deletedAt) continue
    for (const month of ruleMonthsInYear(rule, year)) {
      const key = `${rule.categoryId}|${month}`
      const cell = byCell.get(key)
      if (cell) cell.amount += rule.amount
      else byCell.set(key, { categoryId: rule.categoryId, year, month, amount: rule.amount })
    }
  }
  return [...byCell.values()].sort(
    (a, b) => a.categoryId.localeCompare(b.categoryId) || a.year - b.year || a.month - b.month,
  )
}
