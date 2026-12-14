import { describe, expect, it } from 'vitest'
import { accountBalanceAt, accountYearBalances, type AccountData } from './accounts'
import type { Account } from './types'

const account = (over: Partial<Account> = {}): Account => ({
  id: 'konto-1',
  name: 'Oszczędności',
  type: 'savings',
  flows: [],
  monthlyDelta: 0,
  updatedAt: 0,
  ...over,
})

const empty: AccountData = { entries: [], withdrawals: [], snapshots: [] }
const e = (categoryId: string, year: number, month: number, amount: number) => ({ categoryId, year, month, amount })

describe('accountBalanceAt – saldo konta w miesiącu', () => {
  it('bez snapshotu sumuje monthlyDelta, przepływy i wypłaty', () => {
    const acc = account({
      flows: [{ categoryId: 'nadplata', factor: -1 }],
      monthlyDelta: -1000_00,
    })
    const data: AccountData = {
      entries: [e('nadplata', 2026, 1, 5000_00), e('nadplata', 2026, 2, 2000_00), e('inna', 2026, 1, 999_00)],
      withdrawals: [{ accountId: 'konto-1', year: 2026, month: 2, amount: 300_00 }],
      snapshots: [],
    }
    // Start: zero przed styczniem (najwcześniejszy wpis). Styczeń: −1000 − 5000 = −6000.
    // Luty: −1000 − 2000 − 300 = −9300. Marzec: −1000 → −10300.
    expect(accountBalanceAt(acc, { year: 2026, month: 1 }, data)).toBe(-6000_00)
    expect(accountBalanceAt(acc, { year: 2026, month: 2 }, data)).toBe(-9300_00)
    expect(accountBalanceAt(acc, { year: 2026, month: 3 }, data)).toBe(-10300_00)
  })

  it('snapshot nadpisuje prognozę i kolejne miesiące liczą się od niego', () => {
    const acc = account({ monthlyDelta: -100_00 })
    const data: AccountData = {
      ...empty,
      snapshots: [
        { accountId: 'konto-1', year: 2026, month: 2, value: 5000_00 },
        { accountId: 'konto-1', year: 2026, month: 6, value: 1000_00 },
        { accountId: 'konto-inne', year: 2026, month: 3, value: 99999_00 },
      ],
    }
    expect(accountBalanceAt(acc, { year: 2026, month: 1 }, data)).toBe(0)
    expect(accountBalanceAt(acc, { year: 2026, month: 2 }, data)).toBe(5000_00)
    expect(accountBalanceAt(acc, { year: 2026, month: 3 }, data)).toBe(4900_00)
    expect(accountBalanceAt(acc, { year: 2026, month: 6 }, data)).toBe(1000_00) // kolejny snapshot
    expect(accountBalanceAt(acc, { year: 2026, month: 7 }, data)).toBe(900_00)
  })

  it('wypłata z oszczędności zmniejsza saldo, wpłata z dodatnim factor zwiększa', () => {
    const acc = account({ flows: [{ categoryId: 'wplata', factor: 1 }] })
    const data: AccountData = {
      entries: [e('wplata', 2026, 1, 1000_00)],
      withdrawals: [{ accountId: 'konto-1', year: 2026, month: 2, amount: 400_00 }],
      snapshots: [{ accountId: 'konto-1', year: 2026, month: 1, value: 2000_00 }],
    }
    expect(accountBalanceAt(acc, { year: 2026, month: 2 }, data)).toBe(1600_00)  })

  it('accountYearBalances zwraca 12 sald', () => {
    const acc = account({ monthlyDelta: -100_00 })
    const balances = accountYearBalances(acc, 2026, {
      ...empty,
      snapshots: [{ accountId: 'konto-1', year: 2026, month: 1, value: 1000_00 }],
    })
    expect(balances).toHaveLength(12)
    expect(balances[0]).toBe(1000_00)
    expect(balances[11]).toBe(1000_00 - 11 * 100_00)
  })
})
