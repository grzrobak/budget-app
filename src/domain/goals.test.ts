import { describe, expect, it } from 'vitest'
import { goalProgress, maxGoalAmount } from './goals'
import type { Goal } from './types'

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
  it('cel wpłat: przeszłe i bieżące miesiące kwotą, przyszłe planem', () => {
    const progress = goalProgress(goal(), {
      asOf: { year: 2026, month: 3 },
      entries: [e(1, 1000_00), e(2, 1200_00), e(3, 800_00, 1000_00), e(4, 0, 1500_00)],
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
