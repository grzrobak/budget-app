import { describe, expect, it } from 'vitest'
import { planFromRules, ruleCoversMonth, ruleMonthsInYear } from './planRules'
import type { PlanRule } from './types'

const rule = (over: Partial<PlanRule> = {}): PlanRule => ({
  id: 'r1',
  categoryId: 'czynsz',
  amount: 1000_00,
  frequency: 'monthly',
  months: [],
  from: { year: 2026, month: 1 },
  to: null,
  updatedAt: 0,
  ...over,
})

describe('reguły planu', () => {
  it('co miesiąc respektuje od–do', () => {
    const r = rule({ from: { year: 2026, month: 3 }, to: { year: 2026, month: 6 } })
    expect(ruleMonthsInYear(r, 2026)).toEqual([3, 4, 5, 6])
    expect(ruleMonthsInYear(r, 2027)).toEqual([])
    expect(ruleCoversMonth(r, { year: 2026, month: 2 })).toBe(false)
    expect(ruleCoversMonth(r, { year: 2026, month: 7 })).toBe(false)
  })

  it('wybrane miesiące i jednorazowo', () => {
    expect(ruleMonthsInYear(rule({ frequency: 'months', months: [1, 7, 12] }), 2026)).toEqual([1, 7, 12])
    expect(ruleMonthsInYear(rule({ frequency: 'once', from: { year: 2026, month: 5 } }), 2026)).toEqual([5])
    expect(ruleMonthsInYear(rule({ frequency: 'once', from: { year: 2026, month: 5 } }), 2027)).toEqual([])
  })

  it('plan roku: komórki z reguł, nakładające się reguły sumują kwoty', () => {
    const cells = planFromRules(
      [
        rule({ amount: 500_00, from: { year: 2026, month: 1 }, to: { year: 2026, month: 2 } }),
        rule({ id: 'r2', amount: 200_00, frequency: 'once', from: { year: 2026, month: 2 } }),
        rule({ id: 'r3', categoryId: 'prąd', amount: 300_00, frequency: 'months', months: [2] }),
      ],
      2026,
    )
    expect(cells).toEqual([
      { categoryId: 'czynsz', year: 2026, month: 1, amount: 500_00 },
      { categoryId: 'czynsz', year: 2026, month: 2, amount: 700_00 },
      { categoryId: 'prąd', year: 2026, month: 2, amount: 300_00 },
    ])
  })

  it('pomija reguły usunięte', () => {
    expect(planFromRules([rule({ deletedAt: 1 })], 2026)).toEqual([])
  })
})
