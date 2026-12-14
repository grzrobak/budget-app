import { describe, expect, it } from 'vitest'
import {
  addableCategories,
  inheritedMethod,
  monthSections,
  pluralPl,
  shiftMonth,
  standingOrdersToMark,
  togglePaid,
  trackerRows,
  undoableEntries,
} from './monthView'
import type { Category, Entry, Group } from './types'

// Zmyślone dane.

const groups: Group[] = [
  // Celowo inna kolejność niż rozliczenie – sekcje idą wg grup, nie rozliczenia.
  { id: 'g-savings', name: 'Oszczędności', order: 1, color: '#1f6f50', updatedAt: 0 },
  { id: 'g-regular', name: 'Dom i media', order: 2, color: '#2f6fb0', updatedAt: 0 },
  { id: 'g-business', name: 'Działalność', order: 3, color: '#455a64', updatedAt: 0 },
]
const categories: Category[] = [
  { id: 'pensja', name: 'pensja', kind: 'income', includeInBalance: true, defaultAmount: 800000, order: 10, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'czynsz', name: 'czynsz', kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 120000, order: 1, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'prad', name: 'prąd', kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 20000, order: 2, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'gaz', name: 'gaz', kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 10000, order: 3, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'kino', name: 'kino', kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 0, order: 4, archived: true, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'oszcz', name: 'oszczędności', kind: 'expense', accounting: 'savings', groupId: 'g-savings', defaultAmount: 100000, order: 5, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'hipoteka', name: 'hipoteka', kind: 'tracker', defaultAmount: 0, order: 6, archived: false, method: 'manual', variable: false, updatedAt: 0 },
]

const e = (categoryId: string, paid: boolean, month = 12, year = 2026): Entry => ({
  id: `${categoryId}-${year}-${month}`,
  categoryId,
  year,
  month,
  planned: 100,
  amount: 100,
  paid,
  method: null,
  note: '',
  updatedAt: 0,
})

describe('monthSections', () => {
  const entries = [
    e('czynsz', true),
    e('prad', false),
    e('gaz', true),
    e('pensja', false),
    e('hipoteka', false),
    e('oszcz', true),
    e('czynsz', false, 11), // inny miesiąc
  ]
  const sections = monthSections(entries, categories, groups, 2026, 12)

  it('przychody, potem grupy wydatków wg kolejności grup; bez trackerów i pustych sekcji', () => {
    expect(sections.map((s) => [s.id, s.label, s.color])).toEqual([
      ['income', 'Przychody', null],
      ['g-savings', 'Oszczędności', '#1f6f50'],
      ['g-regular', 'Dom i media', '#2f6fb0'],
    ])
  })

  it('w sekcji najpierw niezapłacone, potem po kolejności kategorii', () => {
    expect(sections[2]!.rows.map((r) => r.category.id)).toEqual(['prad', 'czynsz', 'gaz'])
  })

  it('suma każdej sekcji (planowane i zapłacone)', () => {
    expect(sections.map((s) => s.total)).toEqual([100, 100, 300])
  })

  it('wydatek z nieistniejącą grupą trafia do „Bez grupy”', () => {
    const lost: Category = { ...categories[1]!, id: 'zgubiona', groupId: 'usunieta' } as Category
    const s = monthSections([e('zgubiona', false)], [lost], groups, 2026, 12)
    expect(s.map((x) => x.label)).toEqual(['Bez grupy'])
  })

  it('uwzględnia tylko wybrany miesiąc', () => {
    expect(sections.flatMap((s) => s.rows).every((r) => r.entry.month === 12)).toBe(true)
  })
})

describe('addableCategories', () => {
  it('zwraca niezarchiwizowane kategorie (także salda) bez wpisu w miesiącu', () => {
    const entries = [e('czynsz', true), e('pensja', false), e('prad', false, 11)]
    expect(addableCategories(categories, entries, 2026, 12).map((c) => c.id)).toEqual(['prad', 'gaz', 'oszcz', 'hipoteka'])
  })
})

describe('togglePaid', () => {
  it('odhaczenie bez sposobu ustawia „ręcznie”', () => {
    expect(togglePaid({ paid: false, method: null })).toEqual({ paid: true, method: 'manual' })
  })
  it('odhaczenie zachowuje zlecenie stałe', () => {
    expect(togglePaid({ paid: false, method: 'standing_order' })).toEqual({ paid: true, method: 'standing_order' })
  })
  it('odznaczenie zachowuje sposób', () => {
    expect(togglePaid({ paid: true, method: 'standing_order' })).toEqual({ paid: false, method: 'standing_order' })
  })
})

describe('shiftMonth', () => {
  it('przechodzi przez granicę roku', () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 })
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 })
    expect(shiftMonth(2026, 6, -1)).toEqual({ year: 2026, month: 5 })
  })
})

const withMethod = (entry: Entry, method: Entry['method']): Entry => ({ ...entry, method })

describe('standingOrdersToMark', () => {
  it('wybiera niezapłacone wydatki ze zleceniem stałym z danego miesiąca', () => {
    const entries = [
      withMethod(e('czynsz', false), 'standing_order'), // tak
      withMethod(e('prad', true), 'standing_order'), // już zapłacone
      withMethod(e('gaz', false), 'manual'), // ręcznie
      e('oszcz', false), // bez sposobu
      withMethod(e('pensja', false), 'standing_order'), // przychód zleceniem – nie
      withMethod(e('czynsz', false, 11), 'standing_order'), // inny miesiąc
      withMethod(e('hipoteka', false), 'standing_order'), // saldo – nie
      withMethod(e('nieznana', false), 'standing_order'), // nieznana kategoria – nie
    ]
    expect(standingOrdersToMark(entries, categories, 2026, 12).map((x) => x.categoryId)).toEqual(['czynsz'])
  })

  it('pusto, gdy nie ma czego odhaczać', () => {
    expect(standingOrdersToMark([withMethod(e('czynsz', true), 'standing_order')], categories, 2026, 12)).toEqual([])
  })
})

describe('trackerRows', () => {
  it('zwraca salda miesiąca w kolejności kategorii', () => {
    const entries = [e('hipoteka', false), e('czynsz', false), e('hipoteka', false, 11)]
    expect(trackerRows(entries, categories, 2026, 12).map((r) => [r.category.id, r.entry.month])).toEqual([['hipoteka', 12]])
  })
})

describe('inheritedMethod', () => {
  it('dziedziczy sposób z ostatniego wpisu, bez wpisu – brak', () => {
    expect(inheritedMethod(withMethod(e('czynsz', true), 'standing_order'))).toBe('standing_order')
    expect(inheritedMethod(withMethod(e('czynsz', true), 'manual'))).toBe('manual')
    expect(inheritedMethod(e('czynsz', true))).toBeNull()
    expect(inheritedMethod(undefined)).toBeNull()
  })
})

describe('pluralPl', () => {
  it.each([
    [1, 'zlecenie'],
    [2, 'zlecenia'],
    [4, 'zlecenia'],
    [5, 'zleceń'],
    [12, 'zleceń'],
    [14, 'zleceń'],
    [22, 'zlecenia'],
    [25, 'zleceń'],
    [0, 'zleceń'],
  ])('%i → %s', (n, word) => {
    expect(pluralPl(n, 'zlecenie', 'zlecenia', 'zleceń')).toBe(word)
  })
})

describe('undoableEntries', () => {
  const at = (entry: Entry, updatedAt: number, over: Partial<Entry> = {}): Entry => ({ ...entry, updatedAt, ...over })
  const czynsz = at(e('czynsz', false), 1)
  const prad = at(e('prad', false), 1)
  const gaz = at(e('gaz', false), 1)
  const before = [czynsz, prad, gaz]
  // Operacja zbiorcza zapisała wszystkie trzy z updatedAt = 10.
  const after = before.map((x) => at(x, 10, { paid: true }))

  it('przywraca wszystkie, gdy nic się nie zmieniło', () => {
    expect(undoableEntries(before, after, after)).toEqual({ restore: before, skipped: 0 })
  })

  it('pomija wpisy zmienione lub usunięte po operacji', () => {
    const current = [after[0]!, at(after[1]!, 20, { amount: 999 })] // gaz usunięty, prąd zmieniony
    expect(undoableEntries(before, after, current)).toEqual({ restore: [czynsz], skipped: 2 })
  })
})
