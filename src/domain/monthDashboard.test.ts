import { describe, expect, it } from 'vitest'
import {
  finishedInstallments,
  groupSpending,
  manualRows,
  standingOrderSummary,
} from './monthDashboard'
import type { Category, Entry, Group } from './types'

const cat = (over: Partial<Category> & { id: string; kind: Category['kind'] }): Category =>
  ({
    name: over.id,
    defaultAmount: 0,
    order: 1,
    archived: false,
    method: 'manual',
    variable: false,
    updatedAt: 0,
    ...(over.kind === 'expense' ? { accounting: 'regular', groupId: 'g-dom' } : {}),
    ...(over.kind === 'income' ? { includeInBalance: true } : {}),
    ...over,
  }) as Category

const entry = (over: Partial<Entry> & Pick<Entry, 'categoryId' | 'year' | 'month' | 'amount'>): Entry => ({
  id: `${over.categoryId}-${over.year}-${over.month}`,
  planned: over.amount,
  paid: false,
  method: null,
  note: '',
  updatedAt: 0,
  ...over,
})

const groups: Group[] = [
  { id: 'g-dom', name: 'Dom i media', order: 1, color: '#2f6fb0', updatedAt: 0 },
  { id: 'g-car', name: 'Samochód', order: 2, color: '#607d8b', updatedAt: 0 },
  { id: 'g-empty', name: 'Puste', order: 3, color: '#000000', updatedAt: 0 },
]

const categories: Category[] = [
  cat({ id: 'czynsz', kind: 'expense', groupId: 'g-dom', order: 1 }),
  cat({ id: 'prąd', kind: 'expense', groupId: 'g-dom', order: 2 }),
  cat({ id: 'rata', kind: 'expense', groupId: 'g-car', order: 3 }),
  cat({ id: 'pensja', kind: 'income', order: 4 }),
]

/** 12 miesięcy przed marcem 2026 z podaną kwotą. */
const history12 = (categoryId: string, amount: number, end = { year: 2026, month: 3 }): Entry[] => {
  const result: Entry[] = []
  for (let i = 12; i >= 1; i--) {
    const index = end.year * 12 + (end.month - 1) - i
    result.push(entry({ categoryId, year: Math.floor(index / 12), month: (index % 12) + 1, amount }))
  }
  return result
}

describe('groupSpending – „Na co idzie"', () => {
  const entries = [
    ...history12('czynsz', 1000_00),
    ...history12('rata', 500_00),
    ...history12('pensja', 9999_00),
    entry({ categoryId: 'czynsz', year: 2026, month: 3, amount: 1200_00 }),
    entry({ categoryId: 'prąd', year: 2026, month: 3, amount: 200_00 }),
    entry({ categoryId: 'rata', year: 2026, month: 3, amount: 500_00 }),
  ]

  it('grupuje wydatki miesiąca z „zwykle" i odchyleniem', () => {
    const rows = groupSpending(entries, categories, groups, 2026, 3)
    expect(rows.map((r) => r.label)).toEqual(['Dom i media', 'Samochód']) // pusta grupa pominięta
    expect(rows[0]).toMatchObject({
      total: 1400_00,
      usual: { average: 1000_00, months: 12 },
      deviation: { deviates: true, excess: 400_00 },
    })
    expect(rows[1]).toMatchObject({ total: 500_00, deviation: { deviates: false } })
    // Wspólna skala pasków – największa wartość.
    expect(rows.map((r) => r.scale)).toEqual([1400_00, 1400_00])
  })

  it('pomija grupy bez wpisów w miesiącu', () => {
    expect(groupSpending(entries, categories, groups, 2026, 4)).toEqual([])
  })
})

describe('finishedInstallments – zakończone raty', () => {
  const past = history12('rata', 500_00)

  it('zerowa kwota po dodatniej historii to podpowiedź o zakończonej racie', () => {
    const entries = [...past, entry({ categoryId: 'rata', year: 2026, month: 3, amount: 0 })]
    expect(finishedInstallments(entries, categories, 2026, 3).map((c) => c.id)).toEqual(['rata'])
  })

  it('bez historii albo z niezerową kwotą – nic', () => {
    expect(finishedInstallments([entry({ categoryId: 'rata', year: 2026, month: 3, amount: 0 })], categories, 2026, 3)).toEqual([])
    expect(finishedInstallments([...past, entry({ categoryId: 'rata', year: 2026, month: 3, amount: 500_00 })], categories, 2026, 3)).toEqual([])
  })
})

describe('manualRows – „Do zapłaty ręcznie"', () => {
  const entries = [
    ...history12('czynsz', 500_00),
    entry({ categoryId: 'czynsz', year: 2026, month: 3, amount: 900_00 }),
    entry({ categoryId: 'czynsz', year: 2026, month: 3, amount: 1, paid: true }),
    entry({ categoryId: 'rata', year: 2026, month: 3, amount: 500_00, method: 'standing_order' }),
    entry({ categoryId: 'pensja', year: 2026, month: 3, amount: 8000_00 }),
  ]

  it('tylko niezapłacone wydatki bez zlecenia, z „zwykle" i odchyleniem', () => {
    const rows = manualRows(entries, categories, entries, 2026, 3)
    expect(rows.map((r) => r.category.id)).toEqual(['czynsz'])
    expect(rows[0]).toMatchObject({ usual: { average: 500_00 }, deviation: { deviates: true } })
  })
})

describe('standingOrderSummary – „Zlecenia stałe"', () => {
  const standing = [
    entry({ categoryId: 'czynsz', year: 2026, month: 3, amount: 1000_00, method: 'standing_order', paid: true }),
    entry({ categoryId: 'rata', year: 2026, month: 3, amount: 500_00, method: 'standing_order' }),
    entry({ categoryId: 'prąd', year: 2026, month: 3, amount: 200_00 }),
  ]

  it('zbiera zlecenia, sumy i status', () => {
    expect(standingOrderSummary(standing, categories, 2026, 3)).toMatchObject({
      total: 1500_00,
      unpaid: 500_00,
      allPaid: false,
    })
    expect(standingOrderSummary(standing, categories, 2026, 3).rows.map((r) => r.category.id)).toEqual(['czynsz', 'rata'])
  })

  it('wszystkie opłacone', () => {
    const paid = standing.map((e) => ({ ...e, paid: true }))
    expect(standingOrderSummary(paid, categories, 2026, 3)).toMatchObject({ allPaid: true, unpaid: 0 })
  })
})
