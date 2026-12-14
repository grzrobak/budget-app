import { describe, expect, it } from 'vitest'
import type { Category, Entry } from './types'
import { yearGrid } from './yearGrid'

// Zmyślone dane.
const cat = (id: string, over: Partial<Category> & Pick<Category, 'kind'>): Category =>
  ({ id, name: id, defaultAmount: 0, order: 0, archived: false, updatedAt: 0, ...over }) as Category

const categories: Category[] = [
  cat('hipoteka', { kind: 'tracker', order: 1 }),
  cat('czynsz', { kind: 'expense', group: 'regular', order: 3 }),
  cat('prad', { kind: 'expense', group: 'regular', order: 2 }),
  cat('ksiegowa', { kind: 'expense', group: 'business', order: 4 }),
  cat('pensja', { kind: 'income', includeInBalance: true, order: 9 }),
  cat('stare', { kind: 'expense', group: 'regular', order: 5, archived: true }),
  cat('stare-z-wpisem', { kind: 'expense', group: 'savings', order: 6, archived: true }),
]

const e = (categoryId: string, month: number, amount: number, year = 2026): Entry => ({
  id: `${categoryId}-${year}-${month}`,
  categoryId,
  year,
  month,
  amount,
  paid: false,
  method: null,
  note: '',
  updatedAt: 0,
})

const entries = [
  e('czynsz', 1, 120000),
  e('czynsz', 12, 125000),
  e('prad', 2, -5000), // zwrot
  e('prad', 3, 20000),
  e('pensja', 1, 800000),
  e('hipoteka', 1, 25000000),
  e('hipoteka', 2, 24900000),
  e('stare-z-wpisem', 6, 1000),
  e('czynsz', 1, 999999, 2025), // inny rok
]

const grid = yearGrid(categories, entries, 2026)
const row = (id: string) => grid.flatMap((s) => s.rows).find((r) => r.category.id === id)!

describe('yearGrid', () => {
  it('grupuje w kolejności arkusza, salda na końcu', () => {
    expect(grid.map((s) => [s.id, s.label])).toEqual([
      ['income', 'Przychody'],
      ['regular', 'Wydatki zwykłe'],
      ['savings', 'Oszczędności'],
      ['business', 'Działalność'],
      ['tracker', 'Salda'],
    ])
  })

  it('w grupie kolejność kategorii; kategorie bez wpisów też są (poza zarchiwizowanymi)', () => {
    expect(grid[1]!.rows.map((r) => r.category.id)).toEqual(['prad', 'czynsz'])
    expect(row('ksiegowa').cells.every((c) => c === undefined)).toBe(true)
    expect(grid.flatMap((s) => s.rows).some((r) => r.category.id === 'stare')).toBe(false)
    expect(row('stare-z-wpisem').cells[5]?.amount).toBe(1000)
  })

  it('12 komórek na właściwych miesiącach, tylko z wybranego roku', () => {
    const czynsz = row('czynsz')
    expect(czynsz.cells).toHaveLength(12)
    expect(czynsz.cells.map((c) => c?.amount ?? null)).toEqual([120000, null, null, null, null, null, null, null, null, null, null, 125000])
  })

  it('suma roczna (ze zwrotami); dla sald brak sumy', () => {
    expect(row('czynsz').total).toBe(245000)
    expect(row('prad').total).toBe(15000)
    expect(row('ksiegowa').total).toBe(0)
    expect(row('hipoteka').total).toBeNull()
  })
})
