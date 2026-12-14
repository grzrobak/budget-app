import { describe, expect, it } from 'vitest'
import {
  createDefaultGroups,
  DEFAULT_GROUPS,
  defaultGroupName,
  groupIdForCategory,
  groupNameError,
  matchesRule,
  migrateCategory,
  moveGroup,
  OTHER_GROUP_NAME,
  type LegacyCategory,
} from './groups'
import type { Group } from './types'

let n = 0
const groups = createDefaultGroups(() => `g${++n}`, 1)
const idOf = (name: string) => groups.find((g) => g.name === name)!.id

describe('domyślne grupy i mapowanie', () => {
  it('grupy w zadanej kolejności, „Inne” na końcu, unikalne nazwy i poprawne kolory', () => {
    expect(groups.map((g) => g.name)).toEqual([
      'Kredyt',
      'Raty',
      'Dom i media',
      'Telefony',
      'Ubezpieczenia i zdrowie',
      'Dzieci',
      'Samochód',
      'Oszczędności',
      'Wydatki bieżące',
      'Rodzina',
      'Działalność',
      'Inne',
    ])
    expect(groups.map((g) => g.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(groups.every((g) => /^#[0-9a-f]{6}$/.test(g.color))).toBe(true)
  })

  it('reguła pasuje do co najwyżej jednej grupy (kolejność nie maskuje błędów mapowania)', () => {
    const samples = DEFAULT_GROUPS.flatMap((g) => [...(g.rules.exact ?? []), ...(g.rules.prefix ?? []), ...(g.rules.word ?? [])])
    for (const name of samples) {
      expect(DEFAULT_GROUPS.filter((g) => matchesRule(name, g.rules)).map((g) => g.name)).toHaveLength(1)
    }
  })

  // Zmyślone nazwy.
  it.each([
    ['Kredyt hipoteczny', 'Kredyt'],
    ['nadpłata dom letni', 'Kredyt'],
    ['wkład własny', 'Kredyt'],
    ['telewizor raty', 'Raty'],
    ['rata za laptopa', 'Raty'],
    ['Konsolidacja nadpłata', 'Raty'],
    ['nadpłata konsolidacji', 'Raty'],
    ['IKEA sofa', 'Raty'],
    ['  Prąd ', 'Dom i media'],
    ['opłaty mieszkaniowe', 'Dom i media'],
    ['Plus abonament', 'Telefony'],
    ['t-mobile', 'Telefony'],
    ['ubezpieczenie auta', 'Ubezpieczenia i zdrowie'],
    ['leki', 'Ubezpieczenia i zdrowie'],
    ['przedszkole', 'Dzieci'],
    ['obiady w szkole', 'Dzieci'],
    ['basen zaj. dodatkowe', 'Dzieci'],
    ['szachy', 'Dzieci'],
    ['samochód', 'Samochód'],
    ['Oszczędności lokata', 'Oszczędności'],
    ['na pekao', 'Oszczędności'],
    ['karta', 'Wydatki bieżące'],
    ['inne', 'Wydatki bieżące'], // kategoria „inne” to nie grupa „Inne”
    ['Księgowa', 'Działalność'],
    ['działalność usługi', 'Działalność'],
    ['coś nowego', OTHER_GROUP_NAME],
  ])('%s → %s', (category, group) => {
    expect(defaultGroupName(category)).toBe(group)
  })

  it.each([
    ['plusk', 'prefiks tylko na granicy słowa'],
    ['playstation', 'prefiks tylko na granicy słowa'],
    ['karta podarunkowa', 'exact wymaga całej nazwy'],
    ['dekarz raty', null], // „raty” jako słowo → Raty
    ['sprzątanie', 'bez reguły'],
  ])('%s – %s', (category, why) => {
    expect(defaultGroupName(category)).toBe(why === null ? 'Raty' : OTHER_GROUP_NAME)
  })

  it('brak grupy z mapowania (np. usunięta) → „Inne”, a bez niej → ostatnia grupa', () => {
    const bezKredytu = groups.filter((g) => g.name !== 'Kredyt')
    expect(groupIdForCategory('kredyt hipoteczny', bezKredytu)).toBe(idOf('Inne'))
    const bezInnych = groups.filter((g) => g.name !== 'Inne')
    expect(groupIdForCategory('coś', bezInnych)).toBe(idOf('Działalność'))
    expect(groupIdForCategory('coś', [])).toBeUndefined()
  })
})

describe('migrateCategory', () => {
  const base = { defaultAmount: 100, order: 1, archived: false, updatedAt: 5 }

  it('group → accounting bez zmian; grupa prezentacji wg mapowania', () => {
    const cases: [string, 'regular' | 'savings' | 'business', string][] = [
      ['nadpłata dom letni', 'savings', 'Kredyt'],
      ['oszczędności lokata', 'savings', 'Oszczędności'],
      ['księgowa', 'business', 'Działalność'],
      ['działalność usługi', 'business', 'Działalność'],
      ['karta', 'regular', 'Wydatki bieżące'],
      ['nieznana', 'regular', 'Inne'],
    ]
    for (const [name, group, groupName] of cases) {
      const old: LegacyCategory = { id: name, name, kind: 'expense', group, ...base }
      expect(migrateCategory(old, groups)).toEqual({
        id: name,
        name,
        kind: 'expense',
        accounting: group,
        groupId: idOf(groupName),
        method: 'manual',
        variable: false,
        deletedAt: null,
        ...base,
      })
    }
  })

  it('przychody, salda i kategorie już zmigrowane – bez zmian', () => {
    const income: LegacyCategory = { id: 'p', name: 'pensja', kind: 'income', includeInBalance: false, ...base }
    const tracker: LegacyCategory = { id: 't', name: 'PPK', kind: 'tracker', ...base }
    const defaults = { method: 'manual', variable: false, deletedAt: null }
    expect(migrateCategory(income, groups)).toEqual({ ...income, ...defaults })
    expect(migrateCategory(tracker, groups)).toEqual({ ...tracker, ...defaults })
    const migrated = migrateCategory({ id: 'x', name: 'gaz', kind: 'expense', group: 'regular', ...base }, groups)
    expect(migrateCategory(migrated, groups)).toBe(migrated)
  })
})

describe('moveGroup / groupNameError', () => {
  const g = (id: string, order: number): Group => ({ id, name: id, order, color: '#000000', updatedAt: 0 })
  const list = [g('a', 1), g('b', 2), g('c', 4)]

  it('zamienia z sąsiadem; na brzegu nic', () => {
    expect(Object.fromEntries(moveGroup(list, 'c', -1).map((x) => [x.id, x.order]))).toEqual({ b: 4, c: 2 })
    expect(moveGroup(list, 'a', -1)).toEqual([])
    expect(moveGroup(list, 'c', 1)).toEqual([])
  })

  it('przy powtarzających się order numeruje od nowa', () => {
    const dup = [g('a', 0), g('b', 0)]
    const changed = new Map(moveGroup(dup, 'b', -1).map((x) => [x.id, x.order]))
    expect(changed.get('b')).toBeLessThan(changed.get('a') ?? 1)
  })

  it('nazwa niepusta i unikalna bez wielkości liter', () => {
    expect(groupNameError(list, ' ')).toBe('Podaj nazwę.')
    expect(groupNameError(list, 'A')).toBe('Grupa „a” już istnieje.')
    expect(groupNameError(list, 'A', 'a')).toBeNull()
  })
})
