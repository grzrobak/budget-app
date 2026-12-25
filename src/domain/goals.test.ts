import { describe, expect, it } from 'vitest'
import { goalProgress, maxGoalAmount, planShortfall } from './goals'
import type { Entry, Goal } from './types'

const goal = (over: Partial<Goal> = {}): Goal => ({
  id: 'cel-1',
  year: 2026,
  type: 'contributions',
  categoryId: 'nadplata',
  accountId: null,
  target: 10000_00,
  updatedAt: 0,
  ...over,
})

const e = (month: number, amount: number, planned = amount, year = 2026) => ({
  categoryId: 'nadplata',
  year,
  month,
  amount,
  planned,
})

describe('goalProgress – postęp i prognoza celu', () => {
  it('cel wpłat: prognoza bierze bieżące kwoty, także poprawione w przyszłych miesiącach', () => {
    const progress = goalProgress(goal(), {
      asOf: { year: 2026, month: 3 },
      entries: [e(1, 1000_00), e(2, 1200_00), e(3, 800_00, 1000_00), e(4, 1500_00, 2000_00)],
    })
    expect(progress).toEqual({
      achieved: 3000_00,
      forecast: 4500_00,
      target: 10000_00,
      ratio: 0.3,
      reached: false,
    })
  })

  it('pomija inne kategorie i inne lata', () => {
    const progress = goalProgress(goal(), {
      asOf: { year: 2026, month: 12 },
      entries: [e(1, 500_00), { ...e(1, 999_00), categoryId: 'inna' }, e(1, 700_00, 700_00, 2025)],
    })
    expect(progress.achieved).toBe(500_00)
  })

  it('cel salda: bieżące saldo konta i prognoza na grudzień', () => {
    const progress = goalProgress(
      goal({ type: 'balance', categoryId: null, accountId: 'konto-1' }),
      {
        asOf: { year: 2026, month: 6 },
        entries: [],
        account: { id: 'konto-1', name: 'Oszczędności', type: 'savings', flows: [], monthlyDelta: 100_00, updatedAt: 0 },
        accountData: {
          entries: [],
          withdrawals: [],
          snapshots: [{ accountId: 'konto-1', year: 2026, month: 6, value: 5000_00 }],
        },
      },
    )
    expect(progress.achieved).toBe(5000_00)
    expect(progress.forecast).toBe(5600_00)
    expect(progress.reached).toBe(false)
  })

  it('brak danych → zera', () => {
    expect(goalProgress(goal({ type: 'balance', categoryId: null, accountId: 'brak' }), {
      asOf: { year: 2026, month: 1 },
      entries: [],
    })).toMatchObject({ achieved: 0, forecast: 0, reached: false })
  })
})

describe('maxGoalAmount – maksymalna kwota celu', () => {
  it('ogranicza kwotę tak, żeby nadwyżka nie spadła poniżej zapasu', () => {
    expect(maxGoalAmount(3000_00, 2500_00)).toBe(500_00)
    expect(maxGoalAmount(2500_00, 2500_00)).toBe(0)
    expect(maxGoalAmount(1000_00, 2500_00)).toBe(0)
  })
})

describe('planShortfall – co zrobić z brakującą kwotą celu', () => {
  const future: Pick<Entry, 'id' | 'categoryId' | 'year' | 'month' | 'amount'>[] = [
    { id: 'e4', categoryId: 'cel', year: 2026, month: 4, amount: 1000_00 },
    { id: 'e3', categoryId: 'cel', year: 2026, month: 3, amount: 1000_00 },
    { id: 'e5', categoryId: 'cel', year: 2026, month: 5, amount: 1000_00 },
  ]

  it('odpuść – nic nie zmienia', () => {
    expect(planShortfall('skip', 300_00, future)).toEqual({ changes: [], unassigned: 300_00 })
  })

  it('dołóż w następnym miesiącu – całość do najbliższego wpisu', () => {
    expect(planShortfall('next', 300_00, future)).toEqual({
      changes: [{ id: 'e3', categoryId: 'cel', year: 2026, month: 3, amount: 1300_00 }],
      unassigned: 0,
    })
  })

  it('rozłóż na resztę roku – po równo, reszta groszy na pierwsze wpisy', () => {
    const plan = planShortfall('spread', 300_00, future)
    expect(plan.changes.map((c) => [c.month, c.amount])).toEqual([
      [3, 1100_00],
      [4, 1100_00],
      [5, 1100_00],
    ])
    expect(plan.unassigned).toBe(0)

    // 301 groszy / 3 = 100 i 1 grosz reszty – pierwszy wpis dostaje o grosz więcej.
    const withRest = planShortfall('spread', 301, future)
    expect(withRest.changes.map((c) => c.amount)).toEqual([1000_00 + 101, 1000_00 + 100, 1000_00 + 100])
  })

  it('brak przyszłych wpisów – kwota nierozdzielona', () => {
    expect(planShortfall('spread', 300_00, [])).toEqual({ changes: [], unassigned: 300_00 })
  })

  it('różnica ujemna lub zerowa – nic', () => {
    expect(planShortfall('next', -100, future)).toEqual({ changes: [], unassigned: 0 })
    expect(planShortfall('spread', 0, future)).toEqual({ changes: [], unassigned: 0 })
  })
})
