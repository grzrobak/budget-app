import type { Grosze } from './money'
import type { Account, Id, Snapshot, YearMonth } from './types'
import { monthOrdinal } from './yearMonth'

/** Odpowiedzi na proste pytania, z których powstają `monthlyDelta` i `flows` konta. */
export interface AccountAnswers {
  /** Kredyt: ile kapitału spłaca rata. Oszczędności: ile dochodzi co miesiąc poza budżetem. Bez znaku. */
  monthly: Grosze
  /** Pozycja budżetu: nadpłata kredytu albo wpłata na oszczędności; `null` = brak. */
  categoryId: Id | null
}

/** Ustawienia konta, od których zależy prognoza. */
export type ForecastSettings = Pick<Account, 'type' | 'monthlyDelta' | 'flows'>

/** Czy wiadomo, jak saldo zmienia się między stanami z banku – bez tego prognoza byłaby myląca. */
export const canForecast = (account: Pick<Account, 'monthlyDelta' | 'flows'>): boolean =>
  account.monthlyDelta !== 0 || account.flows.length > 0

export function answersOf(account: ForecastSettings): AccountAnswers {
  return { monthly: Math.abs(account.monthlyDelta), categoryId: account.flows[0]?.categoryId ?? null }
}

/**
 * Zamienia odpowiedzi na ustawienia konta. Znak wynika z rodzaju konta: kredyt maleje, oszczędności rosną.
 * Dalsze przepływy (np. ustawione przy imporcie) zostają, dopóki nie zmienia się rodzaj konta.
 */
export function applyAnswers(
  account: ForecastSettings,
  type: Account['type'],
  answers: AccountAnswers,
): ForecastSettings {
  const sameType = type === account.type
  if (type === 'other') {
    return sameType
      ? { type, monthlyDelta: account.monthlyDelta, flows: account.flows }
      : { type, monthlyDelta: 0, flows: [] }
  }
  const sign = type === 'loan' ? -1 : 1
  const monthly = Math.abs(answers.monthly)
  const rest = sameType ? account.flows.slice(1).filter((f) => f.categoryId !== answers.categoryId) : []
  return {
    type,
    monthlyDelta: monthly === 0 ? 0 : sign * monthly,
    flows: [...(answers.categoryId ? [{ categoryId: answers.categoryId, factor: sign }] : []), ...rest],
  }
}

/** Ostatni stan z banku do podanego miesiąca włącznie. */
export function latestSnapshot(
  snapshots: readonly Snapshot[],
  accountId: Id,
  asOf: YearMonth,
): Snapshot | null {
  return snapshots
    .filter((s) => s.accountId === accountId && monthOrdinal(s) <= monthOrdinal(asOf))
    .reduce<Snapshot | null>((last, s) => (!last || monthOrdinal(s) > monthOrdinal(last) ? s : last), null)
}
