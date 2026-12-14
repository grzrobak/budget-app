import type { Grosze } from './money'
import type { Account, Entry, Snapshot, Withdrawal, YearMonth } from './types'
import { monthOrdinal } from './yearMonth'

/** Dane, z których liczy się saldo konta (fragmenty rekordów wystarczą). */
export interface AccountData {
  entries: readonly Pick<Entry, 'categoryId' | 'year' | 'month' | 'amount'>[]
  withdrawals: readonly Pick<Withdrawal, 'accountId' | 'year' | 'month' | 'amount'>[]
  snapshots: readonly Pick<Snapshot, 'accountId' | 'year' | 'month' | 'value'>[]
}

/**
 * Saldo konta na koniec miesiąca `target`.
 *
 * Baza: najpóźniejszy Snapshot do `target` włącznie – jego wartość nadpisuje prognozę
 * i kolejne miesiące liczą się już od niej. Bez snapshotu prognoza startuje od zera
 * przed najwcześniejszym miesiącem z danymi konta (wpisy przepływów, wypłaty);
 * bez snapshotu i danych saldo to 0.
 *
 * Każdy kolejny miesiąc: saldo += `monthlyDelta` + Σ(wpis × factor przepływu) − wypłaty z oszczędności.
 */
export function accountBalanceAt(account: Account, target: YearMonth, data: AccountData): Grosze {
  const factorByCategory = new Map(account.flows.map((flow) => [flow.categoryId, flow.factor]))
  const flowByMonth = new Map<number, Grosze>()
  let earliest = monthOrdinal(target)

  for (const entry of data.entries) {
    const factor = factorByCategory.get(entry.categoryId)
    if (factor === undefined) continue
    const ordinal = monthOrdinal(entry)
    flowByMonth.set(ordinal, (flowByMonth.get(ordinal) ?? 0) + entry.amount * factor)
    earliest = Math.min(earliest, ordinal)
  }

  const withdrawalsByMonth = new Map<number, Grosze>()
  for (const withdrawal of data.withdrawals) {
    if (withdrawal.accountId !== account.id) continue
    const ordinal = monthOrdinal(withdrawal)
    withdrawalsByMonth.set(ordinal, (withdrawalsByMonth.get(ordinal) ?? 0) + withdrawal.amount)
    earliest = Math.min(earliest, ordinal)
  }

  const targetOrdinal = monthOrdinal(target)
  let latest: Pick<Snapshot, 'accountId' | 'year' | 'month' | 'value'> | null = null
  for (const snapshot of data.snapshots) {
    if (snapshot.accountId !== account.id) continue
    const ordinal = monthOrdinal(snapshot)
    if (ordinal > targetOrdinal) continue
    if (!latest || ordinal > monthOrdinal(latest)) latest = snapshot
  }

  // Od którego miesiąca liczymy i jaka jest wartość przed jego zmianami.
  let from: number
  let balance: Grosze
  if (latest) {
    from = monthOrdinal(latest) + 1
    balance = latest.value
  } else if (flowByMonth.size > 0 || withdrawalsByMonth.size > 0) {
    // Brak punktu odniesienia: zero przed pierwszym miesiącem z danymi.
    from = earliest
    balance = 0
  } else {
    return 0
  }

  for (let ordinal = from; ordinal <= targetOrdinal; ordinal++) {
    balance += account.monthlyDelta
    balance += flowByMonth.get(ordinal) ?? 0
    balance -= withdrawalsByMonth.get(ordinal) ?? 0
  }
  return balance
}

/** Salda konta na koniec kolejnych miesięcy roku (styczeń…grudzień) – do mini-wykresu. */
export function accountYearBalances(account: Account, year: number, data: AccountData): Grosze[] {
  return Array.from({ length: 12 }, (_, i) => accountBalanceAt(account, { year, month: i + 1 }, data))
}
