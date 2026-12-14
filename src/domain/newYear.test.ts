import { describe, expect, it } from 'vitest'
import { changedDefaults, newYearRows, planNewYear } from './newYear'
import type { Category } from './types'

// Zmyślone dane.
const cat = (id: string, over: Partial<Category> & Pick<Category, 'kind'>): Category =>
  ({ id, name: id, defaultAmount: 0, order: 0, archived: false, updatedAt: 0, ...over }) as Category

const categories: Category[] = [
  cat('czynsz', { kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 120000, order: 2 }),
  cat('pensja', { kind: 'income', includeInBalance: true, defaultAmount: 800000, order: 1 }),
  cat('stare', { kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 5000, order: 3, archived: true }),
  cat('hipoteka', { kind: 'tracker', defaultAmount: 0, order: 4 }),
]

describe('newYearRows', () => {
  it('niezarchiwizowane w kolejności; salda domyślnie odznaczone; sposób z ostatniego wpisu', () => {
    const rows = newYearRows(categories, new Map([['czynsz', 'standing_order']]))
    expect(rows.map((r) => [r.category.id, r.include, r.amount, r.method])).toEqual([
      ['pensja', true, 800000, null],
      ['czynsz', true, 120000, 'standing_order'],
      ['hipoteka', false, 0, null],
    ])
  })
})

describe('planNewYear', () => {
  const rows = newYearRows(categories, new Map([['czynsz', 'standing_order']]))

  it('każda zaznaczona kategoria dostaje kwotę w 12 miesiącach jako niezapłacona; budżet z grudnia', () => {
    const plan = planNewYear(2027, rows, 450000, [], [])
    expect(plan.entries).toHaveLength(24)
    expect(plan.entries.filter((e) => e.categoryId === 'czynsz').map((e) => e.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(plan.entries.find((e) => e.categoryId === 'czynsz')).toEqual({
      categoryId: 'czynsz',
      year: 2027,
      month: 1,
      amount: 120000,
      paid: false,
      method: 'standing_order',
      note: '',
      includeInBalance: null,
    })
    expect(plan.budgets).toHaveLength(12)
    expect(plan.budgets.every((b) => b.year === 2027 && b.amount === 450000)).toBe(true)
  })

  it('odznaczone pozycje i zmienione kwoty z podglądu', () => {
    const edited = rows.map((r) =>
      r.category.id === 'pensja' ? { ...r, include: false } : r.category.id === 'czynsz' ? { ...r, amount: 130000 } : r,
    )
    const plan = planNewYear(2027, edited, null, [], [])
    expect(new Set(plan.entries.map((e) => e.categoryId))).toEqual(new Set(['czynsz']))
    expect(plan.entries.every((e) => e.amount === 130000)).toBe(true)
    expect(plan.budgets).toEqual([]) // brak budżetu w grudniu → brak budżetów
    expect(changedDefaults(edited).map((c) => [c.category.id, c.amount])).toEqual([['czynsz', 130000]])
  })

  it('nie nadpisuje istniejących wpisów i budżetów w docelowym roku', () => {
    const plan = planNewYear(
      2027,
      rows,
      450000,
      [
        { categoryId: 'czynsz', year: 2027, month: 1 },
        { categoryId: 'czynsz', year: 2026, month: 2 }, // inny rok – bez znaczenia
      ],
      [{ year: 2027, month: 1 }],
    )
    expect(plan.skippedCells).toBe(1)
    expect(plan.entries.filter((e) => e.categoryId === 'czynsz').map((e) => e.month)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(plan.skippedBudgets).toBe(1)
    expect(plan.budgets.map((b) => b.month)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  })
})
