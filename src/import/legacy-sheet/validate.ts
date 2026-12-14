import type { Grosze } from '../../domain/money'
import { monthSummary } from '../../domain/summary'
import type { Category, Entry, MonthBudget } from '../../domain/types'
import type { ReferenceField } from './parseWorkbook'
import type { ReferenceDraft } from './plan'

export interface Difference {
  year: number
  month: number
  sheetName: string
  field: ReferenceField
  sheet: Grosze
  ours: Grosze
  /** ours − sheet */
  diff: Grosze
}

export interface ValidationReport {
  /** Liczba porównanych wartości. */
  compared: number
  differences: Difference[]
}

export const FIELD_LABELS: Record<ReferenceField, string> = {
  koszty: 'Koszty',
  kosztyBezOszczedzania: 'Koszty bez oszczędzania',
  dochod: 'Dochód',
  zostaje: 'Zostaje',
  nadwyzka: 'Nadwyżka',
}

/** Porównuje nasze monthSummary z wartościami policzonymi przez arkusz (tylko te, które arkusz miał). */
export function compareWithSheet(
  references: readonly ReferenceDraft[],
  categories: readonly Category[],
  entries: readonly Entry[],
  budgets: readonly MonthBudget[],
): ValidationReport {
  const differences: Difference[] = []
  let compared = 0
  for (const ref of references) {
    const monthEntries = entries.filter((e) => e.year === ref.year && e.month === ref.month)
    const budget = budgets.find((b) => b.year === ref.year && b.month === ref.month)?.amount ?? 0
    const ours = monthSummary(monthEntries, categories, budget)
    for (const field of Object.keys(FIELD_LABELS) as ReferenceField[]) {
      const sheet = ref.values[field]
      if (sheet === undefined) continue
      compared++
      if (ours[field] !== sheet) {
        differences.push({ year: ref.year, month: ref.month, sheetName: ref.sheetName, field, sheet, ours: ours[field], diff: ours[field] - sheet })
      }
    }
  }
  differences.sort((a, b) => a.year - b.year || a.month - b.month)
  return { compared, differences }
}
