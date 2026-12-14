import type { Grosze } from '../../domain/money'
import { accountBalanceAt, type AccountData } from '../../domain/accounts'
import { monthSummary } from '../../domain/summary'
import type { Category, Entry, MonthBudget } from '../../domain/types'
import type { ReferenceField } from './parseWorkbook'
import type { AccountDraft, EntryDraft, ReferenceDraft, WithdrawalDraft } from './plan'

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

export interface AccountDifference {
  accountKey: string
  accountName: string
  year: number
  month: number
  /** Wartość formuły w arkuszu. */
  sheet: Grosze
  /** Nasza prognoza salda (Snapshoty + przepływy + stała zmiana). */
  forecast: Grosze
  /** forecast − sheet */
  diff: Grosze
}

/**
 * Porównuje naszą prognozę salda konta z wartościami formuł arkusza.
 * Wartości wpisane ręcznie są Snapshotami (punktem odniesienia), więc porównujemy tylko miesiące z formułą.
 * Klucze kategorii z planu pełnią tu rolę id (prognoza liczy się przed importem).
 */
export function compareAccountForecasts(
  accounts: readonly AccountDraft[],
  entries: readonly EntryDraft[],
  withdrawals: readonly WithdrawalDraft[],
  withdrawalAccountKey: string | null,
): AccountDifference[] {
  const differences: AccountDifference[] = []
  const entryPoints = entries.map((e) => ({ categoryId: e.categoryKey, year: e.year, month: e.month, amount: e.amount }))
  for (const account of accounts) {
    const data: AccountData = {
      entries: entryPoints,
      withdrawals:
        account.key === withdrawalAccountKey
          ? withdrawals.map((w) => ({ accountId: account.key, year: w.year, month: w.month, amount: w.amount }))
          : [],
      snapshots: account.snapshots.map((s) => ({ accountId: account.key, year: s.year, month: s.month, value: s.value })),
    }
    const pseudo = {
      id: account.key,
      name: account.name,
      type: account.type,
      flows: account.flows.map((f) => ({ categoryId: f.categoryKey, factor: f.factor })),
      monthlyDelta: account.monthlyDelta,
      updatedAt: 0,
    }
    for (const point of account.forecast) {
      const forecast = accountBalanceAt(pseudo, { year: point.year, month: point.month }, data)
      if (forecast === point.value) continue
      differences.push({
        accountKey: account.key,
        accountName: account.name,
        year: point.year,
        month: point.month,
        sheet: point.value,
        forecast,
        diff: forecast - point.value,
      })
    }
  }
  return differences.sort(
    (a, b) => a.accountKey.localeCompare(b.accountKey) || a.year - b.year || a.month - b.month,
  )
}
