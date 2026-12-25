import { describe, expect, it } from 'vitest'
import { answersOf, applyAnswers, canForecast, latestSnapshot } from './accountSetup'
import type { Account, Snapshot } from './types'

// Zmyślone dane.
const account = (over: Partial<Account> = {}): Account => ({
  id: 'a', name: 'Konto', type: 'loan', flows: [], monthlyDelta: 0, updatedAt: 0, ...over,
})

describe('ustawienia konta z prostych odpowiedzi', () => {
  it('kredyt: kapitał i nadpłata zmniejszają saldo', () => {
    expect(applyAnswers(account(), 'loan', { monthly: 800_00, categoryId: 'n' })).toEqual({
      type: 'loan', monthlyDelta: -800_00, flows: [{ categoryId: 'n', factor: -1 }],
    })
  })

  it('oszczędności: wpłata zwiększa saldo, brak kwoty to 0', () => {
    const result = applyAnswers(account({ type: 'savings' }), 'savings', { monthly: 0, categoryId: 'w' })
    expect(result.flows).toEqual([{ categoryId: 'w', factor: 1 }])
    expect(Object.is(result.monthlyDelta, 0)).toBe(true)
  })

  it('poprawia zły znak, a odpowiedzi odczytuje bez znaku', () => {
    const wrong = account({ monthlyDelta: 800_00, flows: [{ categoryId: 'n', factor: 1 }] })
    expect(answersOf(wrong)).toEqual({ monthly: 800_00, categoryId: 'n' })
    expect(applyAnswers(wrong, 'loan', answersOf(wrong))).toMatchObject({
      monthlyDelta: -800_00, flows: [{ categoryId: 'n', factor: -1 }],
    })
  })

  it('zachowuje dalsze przepływy, ale zmiana rodzaju konta zaczyna od nowa', () => {
    const two = account({ flows: [{ categoryId: 'n', factor: -1 }, { categoryId: 'm', factor: -1 }] })
    expect(applyAnswers(two, 'loan', { monthly: 0, categoryId: 'x' }).flows.map((f) => f.categoryId)).toEqual(['x', 'm'])
    expect(applyAnswers(two, 'other', { monthly: 5, categoryId: 'x' })).toEqual({ type: 'other', monthlyDelta: 0, flows: [] })
  })

  it('bez ustawień nie ma prognozy', () => {
    expect(canForecast(account())).toBe(false)
    expect(canForecast(account({ monthlyDelta: -1 }))).toBe(true)
    expect(canForecast(account({ flows: [{ categoryId: 'n', factor: -1 }] }))).toBe(true)
  })
})

describe('latestSnapshot', () => {
  const snap = (accountId: string, year: number, month: number): Snapshot => ({
    id: `${accountId}${year}${month}`, accountId, year, month, value: 1, updatedAt: 0,
  })
  const all = [snap('a', 2026, 9), snap('a', 2025, 12), snap('a', 2026, 4), snap('b', 2026, 10)]

  it('najnowszy stan tego konta do podanego miesiąca', () => {
    expect(latestSnapshot(all, 'a', { year: 2026, month: 12 })?.month).toBe(9)
    expect(latestSnapshot(all, 'a', { year: 2026, month: 2 })?.year).toBe(2025)
    expect(latestSnapshot(all, 'a', { year: 2025, month: 1 })).toBeNull()
  })
})
