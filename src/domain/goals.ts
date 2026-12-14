import { accountBalanceAt, type AccountData } from './accounts'
import type { Grosze } from './money'
import type { Account, Entry, Goal, YearMonth } from './types'
import { compareYearMonth } from './yearMonth'

export interface GoalProgress {
  /** Ile już jest: wpisy do dziś albo bieżące saldo. */
  achieved: Grosze
  /** Prognoza na koniec roku: wpisy z planem na przyszłe miesiące albo saldo na 31.12. */
  forecast: Grosze
  target: Grosze
  /** achieved / target; 0, gdy cel = 0. */
  ratio: number
  /** Czy prognoza osiąga cel. */
  reached: boolean
}

export interface GoalContext {
  /** Bieżący miesiąc – wpisy do niego włącznie liczą się kwotą rzeczywistą, późniejsze planem. */
  asOf: YearMonth
  /** Wszystkie wpisy roku celu (filtrowane po kategorii w środku). */
  entries: readonly Pick<Entry, 'categoryId' | 'year' | 'month' | 'amount' | 'planned'>[]
  /** Konto dla celu salda. */
  account?: Account
  accountData?: AccountData
}

/**
 * Postęp i prognoza celu:
 * - `contributions`: suma wpisów pozycji w roku (przeszłe i bieżące kwotą, przyszłe planem),
 * - `balance`: bieżące saldo konta i prognozowane saldo na 31.12.
 * Brak danych (kategorii/konta) → postęp 0.
 */
export function goalProgress(goal: Goal, context: GoalContext): GoalProgress {
  let achieved: Grosze = 0
  let forecast: Grosze = 0

  if (goal.type === 'contributions' && goal.categoryId) {
    for (const entry of context.entries) {
      if (entry.categoryId !== goal.categoryId || entry.year !== goal.year) continue
      if (compareYearMonth(entry, context.asOf) <= 0) {
        achieved += entry.amount
        forecast += entry.amount
      } else {
        forecast += entry.planned
      }
    }
  } else if (goal.type === 'balance' && goal.accountId && context.account?.id === goal.accountId && context.accountData) {
    achieved = accountBalanceAt(context.account, context.asOf, context.accountData)
    forecast = accountBalanceAt(context.account, { year: goal.year, month: 12 }, context.accountData)
  }

  return {
    achieved,
    forecast,
    target: goal.target,
    ratio: goal.target === 0 ? 0 : achieved / goal.target,
    reached: forecast >= goal.target,
  }
}

/**
 * Największa kwota wpisu celu w miesiącu, przy której nadwyżka ≥ bezpieczny zapas.
 * `surplusWithoutGoal` to Nadwyżka miesiąca policzona BEZ wpisu celu:
 * (Zostaje − budżet na życie) bez tej kwoty. Wynik nigdy nie jest ujemny.
 */
export function maxGoalAmount(surplusWithoutGoal: Grosze, safetyBuffer: Grosze): Grosze {
  return Math.max(0, surplusWithoutGoal - safetyBuffer)
}
