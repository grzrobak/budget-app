import { describe, expect, it } from 'vitest'
import type { Category, Entry, Group } from './types'
import { unusualEntries, yearGrid } from './yearGrid'

// Zmyślone dane.

const groups: Group[] = [
  // Celowo inna kolejność niż rozliczenie – sekcje idą wg grup, nie rozliczenia.
  { id: 'g-savings', name: 'Oszczędności', order: 1, color: '#1f6f50', updatedAt: 0 },
  { id: 'g-regular', name: 'Dom i media', order: 2, color: '#2f6fb0', updatedAt: 0 },
  { id: 'g-business', name: 'Działalność', order: 3, color: '#455a64', updatedAt: 0 },
]
const cat = (id: string, over: Partial<Category> & Pick<Category, 'kind'>): Category =>
  ({ id, name: id, defaultAmount: 0, order: 0, archived: false, updatedAt: 0, ...over }) as Category

const categories: Category[] = [
  cat('hipoteka', { kind: 'tracker', order: 1 }),
  cat('czynsz', { kind: 'expense', accounting: 'regular', groupId: 'g-regular', order: 3 }),
  cat('prad', { kind: 'expense', accounting: 'regular', groupId: 'g-regular', order: 2 }),
  cat('biuro', { kind: 'expense', accounting: 'business', groupId: 'g-business', order: 4 }),
  cat('pensja', { kind: 'income', includeInBalance: true, order: 9 }),
  cat('stare', { kind: 'expense', accounting: 'regular', groupId: 'g-regular', order: 5, archived: true }),
  cat('stare-z-wpisem', { kind: 'expense', accounting: 'savings', groupId: 'g-savings', order: 6, archived: true }),
]

const e = (categoryId: string, month: number, amount: number, year = 2026): Entry => ({
  id: `${categoryId}-${year}-${month}`,
  categoryId,
  year,
  month,
  planned: amount,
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

const grid = yearGrid(categories, groups, entries, 2026, 2026)
const row = (id: string) => grid.flatMap((s) => s.rows).find((r) => r.category.id === id)!

describe('yearGrid', () => {
  it('przychody, grupy wydatków wg kolejności grup, salda na końcu', () => {
    expect(grid.map((s) => [s.id, s.label])).toEqual([
      ['income', 'Przychody'],
      ['g-savings', 'Oszczędności'],
      ['g-regular', 'Dom i media'],
      ['g-business', 'Działalność'],
      ['tracker', 'Salda'],
    ])
  })

  it('sumy grup w miesiącach i za rok; salda bez sumy', () => {
    const dom = grid.find((s) => s.id === 'g-regular')!
    expect(dom.monthTotals).toEqual([120000, -5000, 20000, 0, 0, 0, 0, 0, 0, 0, 0, 125000])
    expect(dom.total).toBe(260000)
    expect(grid.find((s) => s.id === 'g-savings')!.total).toBe(1000)
    expect(grid.find((s) => s.id === 'income')!.total).toBe(800000)
    const salda = grid.find((s) => s.id === 'tracker')!
    expect([salda.monthTotals, salda.total]).toEqual([null, null])
    // Suma sum grup wydatków = suma wydatków (sumy grup nie gubią ani nie dublują wpisów).
    const expenses = grid.filter((s) => s.kind === 'expense').reduce((sum, s) => sum + s.total!, 0)
    expect(expenses).toBe(120000 + 125000 - 5000 + 20000 + 1000)
  })

  it('w grupie kolejność kategorii; kategorie bez wpisów też są (poza zarchiwizowanymi)', () => {
    expect(grid[2]!.rows.map((r) => r.category.id)).toEqual(['prad', 'czynsz'])
    expect(row('biuro').cells.every((c) => c === undefined)).toBe(true)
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
    expect(row('biuro').total).toBe(0)
    expect(row('hipoteka').total).toBeNull()
  })
})

describe('yearGrid – widoczność w roku bieżącym, przeszłym i przyszłym', () => {
  const ids = (g: ReturnType<typeof yearGrid>) => g.flatMap((s) => s.rows.map((r) => r.category.id)).sort()

  it('rok bieżący: niezarchiwizowane (także bez wpisów) + zarchiwizowane z wpisami', () => {
    expect(ids(yearGrid(categories, groups, entries, 2026, 2026))).toEqual(
      ['biuro', 'czynsz', 'hipoteka', 'pensja', 'prad', 'stare-z-wpisem'].sort(),
    )
  })

  it('rok przyszły: jak bieżący (planowanie)', () => {
    expect(ids(yearGrid(categories, groups, entries, 2027, 2026))).toEqual(['biuro', 'czynsz', 'hipoteka', 'pensja', 'prad'].sort())
  })

  it('rok przeszły: tylko kategorie z wpisami w tym roku (także zarchiwizowane); puste grupy znikają', () => {
    const past = [...entries, e('stare', 3, 500, 2025)]
    const grid2025 = yearGrid(categories, groups, past, 2025, 2026)
    expect(ids(grid2025)).toEqual(['czynsz', 'stare'])
    expect(grid2025.map((s) => s.id)).toEqual(['g-regular'])
    // Zarchiwizowana z wpisem wygląda jak każda inna (nic jej nie wyróżnia w danych wiersza).
    expect(Object.keys(grid2025[0]!.rows.find((r) => r.category.id === 'stare')!)).toEqual([
      'category',
      'cells',
      'total',
      'previousTotal',
    ])
  })
})

describe('yearGrid – poprzedni rok i odchylenia', () => {
  const monthly = (amount: number, year: number) =>
    Array.from({ length: 12 }, (_, i) => e('czynsz', i + 1, amount, year))
  const previous = monthly(100000, 2025)
  const current = monthly(150000, 2026)
  const grid = yearGrid(categories, groups, current, 2026, 2026, previous)

  it('kolumna poprzedniego roku: suma kategorii i sekcji; salda bez sumy', () => {
    const dom = grid.find((s) => s.id === 'g-regular')!
    expect(dom.rows.find((r) => r.category.id === 'czynsz')!.previousTotal).toBe(1200000)
    expect(dom.previousTotal).toBe(1200000)
    expect(grid.find((s) => s.id === 'tracker')!.previousTotal).toBeNull()
  })

  it('odchylenie, gdy miesiąc > 1,3 × „zwykle" i różnica ≥ 300 zł', () => {
    const dom = grid.find((s) => s.id === 'g-regular')!
    expect(dom.months![0]).toEqual({ total: 150000, usual: 100000, deviates: true })
    // Pod koniec roku średnia dogoniła nowy poziom – brak odchylenia.
    expect(dom.months![11]!.deviates).toBe(false)
  })

  it('„Co było nietypowe": odchylenia wpisów z notatką', () => {
    const withNote = [{ ...current[0]!, note: 'naprawa' }, ...current.slice(1)]
    const unusual = unusualEntries(withNote, categories, previous, 2026)
    expect(unusual[0]).toMatchObject({ category: { id: 'czynsz' }, usual: 100000, excess: 50000 })
    expect(unusual[0]!.entry.note).toBe('naprawa')
  })

  it('„Co było nietypowe" pomija oszczędności i nadpłaty', () => {
    const savings = categories.map((c) => (c.id === 'czynsz' ? ({ ...c, accounting: 'savings' } as Category) : c))
    expect(unusualEntries(current, savings, previous, 2026)).toEqual([])
  })
})
