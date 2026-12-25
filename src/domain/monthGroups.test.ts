import { describe, expect, it } from 'vitest'
import { laterEntriesToChange, monthGroups } from './monthGroups'
import type { Category, Entry, Group } from './types'

// Zmyślone dane.
const groups: Group[] = [
  { id: 'g-dom', name: 'Dom i media', order: 1, color: '#2f6fb0', updatedAt: 0 },
  { id: 'g-osz', name: 'Oszczędności', order: 2, color: '#1f6f50', updatedAt: 0 },
]
const expense = (id: string, order: number, groupId: string, accounting: 'regular' | 'savings' = 'regular'): Category => ({
  id, name: id, order, kind: 'expense', groupId, accounting, defaultAmount: 0, archived: false,
  method: 'manual', variable: false, updatedAt: 0,
})
const categories = [
  expense('czynsz', 1, 'g-dom'),
  expense('woda', 2, 'g-dom'),
  expense('stara rata', 3, 'g-dom'),
  expense('lokata', 4, 'g-osz', 'savings'),
]
const entry = (categoryId: string, month: number, amount: number, over: Partial<Entry> = {}): Entry => ({
  id: `${categoryId}-${over.year ?? 2026}-${month}`, categoryId, year: 2026, month, planned: amount, amount,
  paid: false, method: null, note: '', updatedAt: 0, ...over,
})

describe('monthGroups', () => {
  const entries = [
    entry('czynsz', 1, 500_00),
    entry('lokata', 1, 100_00),
    entry('czynsz', 2, 1000_00, { paid: true }),
    entry('woda', 2, 50_00),
    entry('stara rata', 2, 0),
    entry('lokata', 2, 5000_00, { paid: true }),
  ]
  const result = monthGroups(entries, categories, groups, 2026, 2)

  it('zapłacone wiersze zostają na swoim miejscu, a zera są osobno', () => {
    expect(result[0]).toMatchObject({ label: 'Dom i media', total: 1050_00, paidCount: 1, allPaid: false })
    expect(result[0]!.rows.map((r) => r.category.id)).toEqual(['czynsz', 'woda'])
    expect(result[0]!.zeroRows.map((r) => r.category.id)).toEqual(['stara rata'])
  })

  it('ostrzega o wyższych kosztach, ale nie o oszczędnościach', () => {
    expect(result[0]!.excess).toBe(550_00)
    expect(result[1]).toMatchObject({ allPaid: true, excess: 0 })
  })

  it('bez historii nie ma ostrzeżenia', () => {
    expect(monthGroups(entries, categories, groups, 2026, 1)[0]!.excess).toBe(0)
  })
})

describe('laterEntriesToChange – „Zmień też kolejne”', () => {
  const entries = [
    entry('czynsz', 1, 100_00),
    entry('czynsz', 2, 100_00),
    entry('czynsz', 3, 100_00),
    entry('czynsz', 4, 100_00, { paid: true }),
    entry('czynsz', 5, 0),
    entry('czynsz', 3, 100_00, { year: 2027 }),
    entry('woda', 3, 100_00),
  ]
  const months = (previous: number, next: number) =>
    laterEntriesToChange(entries, { categoryId: 'czynsz', year: 2026, month: 2 }, previous, next).map((e) => e.month)

  it('tylko późniejsze, niezapłacone miesiące tego roku; zakończone wpłaty zostają zerem', () => {
    expect(months(100_00, 150_00)).toEqual([3])
  })

  it('wznowienie wpłat obejmuje też zera', () => {
    expect(months(0, 150_00)).toEqual([3, 5])
  })

  it('wpisanie 0 kończy wpłaty w kolejnych miesiącach', () => {
    expect(months(100_00, 0)).toEqual([3])
  })
})
