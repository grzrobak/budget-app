import { accountBalanceAt, type AccountData } from './accounts'
import type { Grosze } from './money'
import type { Account, Entry, Goal, Id, Month, YearMonth } from './types'
import { compareYearMonth, monthOrdinal } from './yearMonth'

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

export type ShortfallStrategy = 'skip' | 'next' | 'spread'

export interface ShortfallChange {
  id: Id
  categoryId: Id
  year: number
  month: Month
  /** Nowa kwota wpisu; `planned` się nie zmienia. */
  amount: Grosze
}

export interface ShortfallPlan {
  changes: ShortfallChange[]
  /** Kwota, której nie udało się rozdzielić (brak przyszłych wpisów). */
  unassigned: Grosze
}

/**
 * Co zrobić z brakującą kwotą celu, gdy wpisano mniej niż plan (`difference = planned − wpisane`):
 * - `skip` – odpuść,
 * - `next` – dołóż całość w następny wpis,
 * - `spread` – rozłóż po równo na pozostałe wpisy (ostatnie dostają resztę groszy).
 * `futureEntries` to wpisy tej samej kategorii PO bieżącym miesiącu (dowolny rok), dowolna kolejność.
 * Zmieniamy tylko `amount`, nigdy `planned`.
 */
export function planShortfall(
  strategy: ShortfallStrategy,
  difference: Grosze,
  futureEntries: readonly Pick<Entry, 'id' | 'categoryId' | 'year' | 'month' | 'amount'>[],
): ShortfallPlan {
  if (strategy === 'skip' || difference <= 0) return { changes: [], unassigned: Math.max(0, difference) }
  const future = [...futureEntries].sort((a, b) => monthOrdinal(a) - monthOrdinal(b))
  if (future.length === 0) return { changes: [], unassigned: difference }

  if (strategy === 'next') {
    const first = future[0]!
    return {
      changes: [
        { id: first.id, categoryId: first.categoryId, year: first.year, month: first.month, amount: first.amount + difference },
      ],
      unassigned: 0,
    }
  }

  const base = Math.floor(difference / future.length)
  let rest = difference - base * future.length
  const changes = future.map((entry): ShortfallChange => {
    const extra = rest > 0 ? base + 1 : base
    if (rest > 0) rest--
    return { id: entry.id, categoryId: entry.categoryId, year: entry.year, month: entry.month, amount: entry.amount + extra }
  })
  return { changes, unassigned: 0 }
}
