import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BudgetDatabase } from './db'
import { DexieBudgetRepository } from './DexieBudgetRepository'
import type { EntryInput } from '../repository'

let db: BudgetDatabase
let repo: DexieBudgetRepository
let clock: number
let ids: number

beforeEach(() => {
  db = new BudgetDatabase(`test-${Math.random()}`)
  clock = 1000
  ids = 0
  repo = new DexieBudgetRepository(db, { now: () => clock, newId: () => `id-${++ids}` })
})

afterEach(async () => {
  await db.delete()
})

const cell = (over: Partial<EntryInput> = {}): EntryInput => ({
  categoryId: 'cat-1',
  year: 2026,
  month: 3,
  amount: 12000,
  paid: false,
  method: null,
  note: '',
  ...over,
})

describe('DexieBudgetRepository – kategorie', () => {
  it('nadaje id i updatedAt nowej kategorii, aktualizacja zachowuje id', async () => {
    const created = await repo.saveCategory({
      name: 'czynsz',
      kind: 'expense',
      accounting: 'regular', groupId: 'g-regular',
      defaultAmount: 120000,
      order: 2,
      archived: false,
    })
    expect(created).toMatchObject({ id: 'id-1', updatedAt: 1000 })

    clock = 2000
    const updated = await repo.saveCategory({ ...created, archived: true })
    expect(updated).toMatchObject({ id: 'id-1', updatedAt: 2000, archived: true })
    expect(await repo.listCategories()).toEqual([updated])
  })

  it('zwraca kategorie posortowane po order', async () => {
    await repo.saveCategory({ name: 'B', kind: 'tracker', defaultAmount: 0, order: 2, archived: false })
    await repo.saveCategory({ name: 'A', kind: 'income', includeInBalance: true, defaultAmount: 0, order: 1, archived: false })
    expect((await repo.listCategories()).map((c) => c.name)).toEqual(['A', 'B'])
  })
})

describe('DexieBudgetRepository – wpisy', () => {
  it('upsert tworzy jeden wpis na (categoryId, year, month) i zachowuje jego id', async () => {
    const first = await repo.upsertEntry(cell())
    clock = 5000
    const second = await repo.upsertEntry(cell({ amount: -500, paid: true, method: 'manual', note: 'zwrot' }))

    expect(second).toMatchObject({ id: first.id, amount: -500, paid: true, method: 'manual', updatedAt: 5000 })
    // Bez podanego planu aktualizacja zachowuje dotychczasowy plan.
    expect(second.planned).toBe(first.planned)
    expect(await repo.listEntries(2026)).toEqual([second])
  })

  it('planned: przy tworzeniu = amount, jawnie podany wygrywa', async () => {
    expect((await repo.upsertEntry(cell({ amount: 5000 }))).planned).toBe(5000)
    expect((await repo.upsertEntry(cell({ amount: 6000, planned: 4000 }))).planned).toBe(4000)
  })

  it('różne miesiące, lata i kategorie to osobne wpisy; listEntries filtruje po roku', async () => {
    await repo.upsertEntry(cell())
    await repo.upsertEntry(cell({ month: 4 }))
    await repo.upsertEntry(cell({ categoryId: 'cat-2' }))
    await repo.upsertEntry(cell({ year: 2025 }))

    expect(await repo.listEntries(2026)).toHaveLength(3)
    expect(await repo.listEntries(2025)).toHaveLength(1)
  })

  it('upsertEntries zapisuje wiele wpisów naraz, aktualizując istniejące', async () => {
    const existing = await repo.upsertEntry(cell())
    const saved = await repo.upsertEntries([cell({ amount: 1 }), cell({ month: 4 }), cell({ month: 5 })])
    expect(saved[0]).toMatchObject({ id: existing.id, amount: 1 })
    expect(await repo.listEntries(2026)).toHaveLength(3)
  })

  it('upsertEntries z duplikatem klucza zostawia jeden rekord (ostatni wygrywa)', async () => {
    await repo.upsertEntries([cell({ amount: 1 }), cell({ amount: 2 })])
    expect((await repo.listEntries(2026)).map((e) => e.amount)).toEqual([2])
  })

  it('waliduje miesiąc i kwotę', async () => {
    await expect(repo.upsertEntry(cell({ month: 13 }))).rejects.toThrow(RangeError)
    await expect(repo.upsertEntry(cell({ amount: 12.5 }))).rejects.toThrow(RangeError)
    await expect(repo.upsertEntry(cell({ planned: 12.5 }))).rejects.toThrow(RangeError)
  })
})

describe('DexieBudgetRepository – usuwanie i przywracanie wpisów', () => {
  it('deleteEntry nie usuwa fizycznie – ustawia deletedAt (nagrobek)', async () => {
    const march = await repo.upsertEntry(cell())
    clock = 5000
    await repo.deleteEntry(march.id)
    expect(await db.entries.get(march.id)).toMatchObject({ deletedAt: 5000, updatedAt: 5000 })
    expect(await repo.listEntries(2026)).toEqual([])
  })

  it('deleteEntry usuwa tylko wskazany wpis', async () => {
    const march = await repo.upsertEntry(cell())
    await repo.upsertEntry(cell({ month: 4 }))
    await repo.deleteEntry(march.id)
    expect((await repo.listEntries(2026)).map((e) => e.month)).toEqual([4])
  })

  it('deleteEntry nie usuwa kategorii', async () => {
    const cat = await repo.saveCategory({ name: 'czynsz', kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 0, order: 1, archived: false })
    const entry = await repo.upsertEntry(cell({ categoryId: cat.id }))
    await repo.deleteEntry(entry.id)
    expect(await repo.listCategories()).toHaveLength(1)
  })

  it('deleteEntry nieistniejącego wpisu nie rzuca błędu', async () => {
    await expect(repo.deleteEntry('brak')).resolves.toBeUndefined()
  })

  it('upsert po usunięciu wskrzesza ten sam rekord (jeden aktywny wpis)', async () => {
    const first = await repo.upsertEntry(cell())
    await repo.deleteEntry(first.id)
    clock = 7000
    const again = await repo.upsertEntry(cell({ amount: 999 }))
    expect(again).toMatchObject({ id: first.id, amount: 999, deletedAt: null, updatedAt: 7000 })
    expect(await repo.listEntries(2026)).toEqual([again])
  })

  it('restoreEntry przywraca wpis z tym samym id', async () => {
    const entry = await repo.upsertEntry(cell({ note: 'wakacje', paid: true, method: 'manual' }))
    await repo.deleteEntry(entry.id)
    clock = 9000
    const restored = await repo.restoreEntry(entry)
    expect(restored).toEqual({ ...entry, updatedAt: 9000 })
    expect(await repo.listEntries(2026)).toEqual([restored])
  })
})

describe('DexieBudgetRepository – lastEntryBefore', () => {
  it('zwraca najbliższy wcześniejszy wpis kategorii, także z poprzedniego roku', async () => {
    await repo.upsertEntry(cell({ year: 2025, month: 11, method: 'manual' }))
    await repo.upsertEntry(cell({ year: 2025, month: 12, method: 'standing_order' }))
    await repo.upsertEntry(cell({ year: 2026, month: 2, method: null }))
    await repo.upsertEntry(cell({ categoryId: 'inna', year: 2025, month: 12, method: 'manual' }))

    expect((await repo.lastEntryBefore('cat-1', 2026, 1))?.method).toBe('standing_order')
    expect((await repo.lastEntryBefore('cat-1', 2026, 3))).toMatchObject({ year: 2026, month: 2 })
    // Sam miesiąc docelowy się nie liczy.
    expect((await repo.lastEntryBefore('cat-1', 2026, 2))).toMatchObject({ year: 2025, month: 12 })
    expect(await repo.lastEntryBefore('cat-1', 2025, 11)).toBeUndefined()
    expect(await repo.lastEntryBefore('nowa', 2026, 5)).toBeUndefined()
  })
})

describe('DexieBudgetRepository – zastępowanie miesięcy', () => {
  async function seed() {
    await repo.upsertEntries([
      cell({ month: 3 }),
      cell({ month: 3, categoryId: 'cat-2' }),
      cell({ month: 4 }),
      cell({ year: 2025, month: 3 }),
    ])
    await repo.setMonthBudget(2026, 3, 500000)
    await repo.setMonthBudget(2026, 4, 500000)
    await repo.setMonthBudget(2025, 3, 400000)
  }

  it('countMonthsData liczy tylko wskazane miesiące', async () => {
    await seed()
    expect(await repo.countMonthsData([{ year: 2026, month: 3 }])).toEqual({ entries: 2, budgets: 1 })
    expect(await repo.countMonthsData([{ year: 2026, month: 3 }, { year: 2025, month: 3 }])).toEqual({ entries: 3, budgets: 2 })
    expect(await repo.countMonthsData([])).toEqual({ entries: 0, budgets: 0 })
  })

  it('replaceMonths usuwa i zapisuje tylko w podanych miesiącach', async () => {
    await seed()
    const cat = await repo.saveCategory({ name: 'x', kind: 'tracker', defaultAmount: 0, order: 1, archived: false })
    const result = await repo.replaceMonths(
      [{ year: 2026, month: 3 }],
      [cell({ month: 3, categoryId: 'cat-3', amount: 777 })],
      [{ year: 2026, month: 3, amount: 450000 }],
    )
    expect(result.deleted).toEqual({ entries: 2, budgets: 1 })
    expect((await repo.listEntries(2026)).map((e) => [e.categoryId, e.month, e.amount]).sort()).toEqual([
      ['cat-1', 4, 12000],
      ['cat-3', 3, 777],
    ])
    expect(await repo.listEntries(2025)).toHaveLength(1)
    expect((await repo.listMonthBudgets(2026)).map((b) => [b.month, b.amount])).toEqual([
      [3, 450000],
      [4, 500000],
    ])
    expect(await repo.listCategories()).toEqual([cat])
  })

  it('replaceMonths odrzuca wpis spoza zastępowanych miesięcy i niczego nie zmienia', async () => {
    await seed()
    await expect(repo.replaceMonths([{ year: 2026, month: 3 }], [cell({ month: 4 })], [])).rejects.toThrow(RangeError)
    expect(await repo.countMonthsData([{ year: 2026, month: 3 }])).toEqual({ entries: 2, budgets: 1 })
  })

  it('replaceMonths jest atomowe – błąd zapisu cofa usunięcie', async () => {
    await seed()
    const original = db.entries.bulkAdd.bind(db.entries)
    db.entries.bulkAdd = (async () => {
      throw new Error('zapis nie powiódł się')
    }) as unknown as typeof db.entries.bulkAdd
    await expect(repo.replaceMonths([{ year: 2026, month: 3 }], [cell({ month: 3 })], [])).rejects.toThrow()
    db.entries.bulkAdd = original
    expect(await repo.countMonthsData([{ year: 2026, month: 3 }])).toEqual({ entries: 2, budgets: 1 })
  })
})

describe('DexieBudgetRepository – kopia zapasowa', () => {
  it('exportAll zwraca wszystkie dane', async () => {
    const cat = await repo.saveCategory({ name: 'x', kind: 'tracker', defaultAmount: 0, order: 1, archived: false })
    const entry = await repo.upsertEntry(cell({ categoryId: cat.id }))
    const budget = await repo.setMonthBudget(2026, 3, 500000)
    expect(await repo.exportAll()).toEqual({
      format: 'budget-app-backup',
      version: 3,
      exportedAt: new Date(1000).toISOString(),
      groups: await repo.listGroups(),
      categories: [cat],
      entries: [entry],
      monthBudgets: [budget],
      planRules: [],
      accounts: [],
      snapshots: [],
      withdrawals: [],
      goals: [],
      settings: await repo.getSettings(),
    })
  })

  it('usuwa nagrobki z kopii', async () => {
    const entry = await repo.upsertEntry(cell())
    await repo.deleteEntry(entry.id)
    expect((await repo.exportAll()).entries).toEqual([])
  })
})

describe('DexieBudgetRepository – grupy', () => {
  it('saveGroup tworzy i zmienia grupę; zły kolor odrzucony', async () => {
    const g = await repo.saveGroup({ name: 'Wakacje', order: 99, color: '#123abc' })
    expect(g).toEqual({ id: expect.any(String), name: 'Wakacje', order: 99, color: '#123abc', updatedAt: 1000, deletedAt: null })
    clock = 2000
    await repo.saveGroup({ ...g, name: 'Podróże' })
    expect((await repo.listGroups()).find((x) => x.id === g.id)).toMatchObject({ name: 'Podróże', updatedAt: 2000 })
    await expect(repo.saveGroup({ name: 'x', order: 1, color: 'red' })).rejects.toThrow()
  })

  it('deleteGroup przenosi kategorie (także zarchiwizowane) do wybranej grupy', async () => {
    const a = await repo.saveGroup({ name: 'A', order: 100, color: '#000000' })
    const b = await repo.saveGroup({ name: 'B', order: 101, color: '#ffffff' })
    const base = { kind: 'expense' as const, accounting: 'regular' as const, defaultAmount: 0, order: 1 }
    const c1 = await repo.saveCategory({ ...base, name: 'x', groupId: a.id, archived: false })
    const c2 = await repo.saveCategory({ ...base, name: 'y', groupId: a.id, archived: true })
    const c3 = await repo.saveCategory({ ...base, name: 'z', groupId: b.id, archived: false })

    await expect(repo.deleteGroup(a.id, a.id)).rejects.toThrow()
    await expect(repo.deleteGroup(a.id, 'brak')).rejects.toThrow()
    expect((await repo.listGroups()).some((g) => g.id === a.id)).toBe(true)

    clock = 3000
    expect(await repo.deleteGroup(a.id, b.id)).toBe(2)
    const cats = await repo.listCategories()
    expect(cats.map((c) => [c.id, c.kind === 'expense' && c.groupId])).toEqual([
      [c1.id, b.id],
      [c2.id, b.id],
      [c3.id, b.id],
    ])
    expect(cats.find((c) => c.id === c1.id)!.updatedAt).toBe(3000)
    expect((await repo.listGroups()).some((g) => g.id === a.id)).toBe(false)
  })
})

describe('DexieBudgetRepository – plan nowego roku', () => {
  it('zapisuje kategorie, wpisy i budżety; błąd wycofuje całość', async () => {
    const cat = await repo.saveCategory({ name: 'czynsz', kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 1000, order: 1, archived: false })
    await repo.createYearPlan(
      [{ ...cat, defaultAmount: 2000 }],
      [cell({ categoryId: cat.id, year: 2027, month: 1, amount: 2000 })],
      [{ year: 2027, month: 1, amount: 500000 }],
    )
    expect((await repo.listCategories())[0]!.defaultAmount).toBe(2000)
    expect(await repo.listEntries(2027)).toHaveLength(1)
    expect(await repo.listMonthBudgets(2027)).toHaveLength(1)

    await expect(
      repo.createYearPlan(
        [{ ...cat, defaultAmount: 3000 }],
        [cell({ categoryId: cat.id, year: 2028, month: 1 })],
        [{ year: 2028, month: 13 as never, amount: 1 }],
      ),
    ).rejects.toThrow()
    expect((await repo.listCategories())[0]!.defaultAmount).toBe(2000)
    expect(await repo.listEntries(2028)).toEqual([])
  })
})

describe('DexieBudgetRepository – przywracanie kopii', () => {
  it('importAll zastępuje wszystkie dane; eksport → import daje te same dane', async () => {
    const cat = await repo.saveCategory({ name: 'x', kind: 'tracker', defaultAmount: 0, order: 1, archived: false })
    await repo.upsertEntry(cell({ categoryId: cat.id }))
    await repo.setMonthBudget(2026, 3, 500000)
    const backup = await repo.exportAll()

    // Zmiany po kopii – mają zniknąć.
    await repo.saveCategory({ name: 'nowa', kind: 'tracker', defaultAmount: 0, order: 2, archived: false })
    await repo.upsertEntry(cell({ categoryId: cat.id, month: 4 }))
    await repo.setMonthBudget(2026, 4, 1)

    await repo.importAll(backup)
    const again = await repo.exportAll()
    expect({ ...again, exportedAt: '' }).toEqual({ ...backup, exportedAt: '' })
  })

  it('importAll jest atomowe – błąd nie zostawia pustej bazy', async () => {
    const cat = await repo.saveCategory({ name: 'x', kind: 'tracker', defaultAmount: 0, order: 1, archived: false })
    const backup = await repo.exportAll()
    const dup = { ...backup.categories[0]! }
    await expect(repo.importAll({ ...backup, categories: [dup, dup] })).rejects.toThrow()
    expect(await repo.listCategories()).toEqual([cat])
  })
})

describe('DexieBudgetRepository – budżet miesięczny', () => {
  it('ustawia i nadpisuje budżet miesiąca, zachowując id', async () => {
    const first = await repo.setMonthBudget(2026, 3, 500000)
    clock = 3000
    const second = await repo.setMonthBudget(2026, 3, 450000)
    await repo.setMonthBudget(2026, 1, 500000)
    await repo.setMonthBudget(2025, 3, 400000)

    expect(second).toMatchObject({ id: first.id, amount: 450000, updatedAt: 3000 })
    expect((await repo.listMonthBudgets(2026)).map((b) => [b.month, b.amount])).toEqual([
      [1, 500000],
      [3, 450000],
    ])
  })
})
