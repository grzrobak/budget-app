import 'fake-indexeddb/auto'
import { Dexie } from 'dexie'
import { afterEach, describe, expect, it } from 'vitest'
import { yearSummary } from '../../domain/summary'
import { BudgetDatabase } from './db'
import { DexieBudgetRepository } from './DexieBudgetRepository'

// Zmyślone dane w schemacie v1 (wydatki z polem `group`, bez tabeli grup).
const legacyCategories = [
  { id: 'pensja', name: 'pensja', kind: 'income', includeInBalance: true, defaultAmount: 800000, order: 1, archived: false, updatedAt: 1 },
  { id: '800', name: '800+', kind: 'income', includeInBalance: false, defaultAmount: 80000, order: 2, archived: false, updatedAt: 1 },
  { id: 'prad', name: 'Prąd', kind: 'expense', group: 'regular', defaultAmount: 20000, order: 3, archived: false, updatedAt: 1 },
  { id: 'nadplata', name: 'nadpłata dom letni', kind: 'expense', group: 'savings', defaultAmount: 100000, order: 4, archived: false, updatedAt: 1 },
  { id: 'oszcz', name: 'Oszczędności Lokata', kind: 'expense', group: 'savings', defaultAmount: 50000, order: 5, archived: false, updatedAt: 1 },
  { id: 'biuro', name: 'działalność biuro', kind: 'expense', group: 'business', defaultAmount: 30000, order: 6, archived: false, updatedAt: 1 },
  { id: 'dzialalnosc', name: 'działalność usługi', kind: 'expense', group: 'business', defaultAmount: 10000, order: 7, archived: false, updatedAt: 1 },
  { id: 'kons', name: 'nadpłata konsolidacji', kind: 'expense', group: 'savings', defaultAmount: 40000, order: 8, archived: false, updatedAt: 1 },
  { id: 'nieznana', name: 'hobby', kind: 'expense', group: 'regular', defaultAmount: 5000, order: 9, archived: true, updatedAt: 1 },
  { id: 'ppk', name: 'PPK', kind: 'tracker', defaultAmount: 0, order: 10, archived: false, updatedAt: 1 },
]

const entry = (categoryId: string, month: number, amount: number, extra: object = {}) => ({
  id: `${categoryId}-${month}`,
  categoryId,
  year: 2026,
  month,
  amount,
  paid: false,
  method: null,
  note: '',
  updatedAt: 1,
  ...extra,
})

const legacyEntries = [
  entry('pensja', 1, 800000),
  entry('800', 1, 80000),
  entry('800', 2, 80000, { includeInBalance: true }), // nadpisanie na poziomie wpisu
  entry('pensja', 2, 800000),
  entry('prad', 1, 21000),
  entry('prad', 2, -3000), // zwrot
  entry('nadplata', 1, 100000),
  entry('oszcz', 2, 50000),
  entry('biuro', 1, 30000),
  entry('dzialalnosc', 2, 12000),
  entry('kons', 1, 40000),
  entry('nieznana', 2, 7000),
  entry('ppk', 1, 9999999), // saldo – nie wpływa na podsumowania
]
const legacyBudgets = [
  { id: 'b1', year: 2026, month: 1, amount: 500000, updatedAt: 1 },
  { id: 'b2', year: 2026, month: 2, amount: 450000, updatedAt: 1 },
]

/**
 * Podsumowania policzone ręcznie wg reguł arkusza dla danych powyżej (przed migracją):
 * styczeń – koszty 21000+100000+30000+40000 = 191000; zwykłe 21000; dochód 800000−30000 = 770000;
 *           zostaje 800000−191000 = 609000; nadwyżka 609000−500000 = 109000
 * luty    – koszty −3000+50000+12000+7000 = 66000; zwykłe −3000+7000 = 4000; przychody wliczane 800000+80000;
 *           dochód 880000−12000 = 868000; zostaje 880000−66000 = 814000; nadwyżka 814000−450000 = 364000
 */
const EXPECTED = [
  { koszty: 191000, kosztyBezOszczedzania: 21000, dochod: 770000, zostaje: 609000, budzet: 500000, nadwyzka: 109000 },
  { koszty: 66000, kosztyBezOszczedzania: 4000, dochod: 868000, zostaje: 814000, budzet: 450000, nadwyzka: 364000 },
]

let name = ''
afterEach(async () => {
  await Dexie.delete(name)
})

async function createLegacyDb() {
  name = `migration-${Math.random()}`
  const old = new Dexie(name)
  old.version(1).stores({
    categories: 'id, order, updatedAt',
    entries: 'id, &[categoryId+year+month], year, updatedAt',
    monthBudgets: 'id, &[year+month], year, updatedAt',
  })
  await old.table('categories').bulkAdd(legacyCategories)
  await old.table('entries').bulkAdd(legacyEntries)
  await old.table('monthBudgets').bulkAdd(legacyBudgets)
  old.close()
}

describe('migracja bazy v1 → v3 (grupy, plan/rzeczywistość, soft delete)', () => {
  it('przenosi group → accounting, przypisuje grupy wg mapowania, nieznane → „Inne”', async () => {
    await createLegacyDb()
    const db = new BudgetDatabase(name)
    const repo = new DexieBudgetRepository(db)
    const groups = await repo.listGroups()
    const categories = await repo.listCategories()
    db.close()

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
    const groupName = (id: string) => groups.find((g) => g.id === id)!.name
    const view = categories.map((c) =>
      c.kind === 'expense' ? [c.id, c.accounting, groupName(c.groupId), 'group' in c] : [c.id, c.kind],
    )
    expect(view).toEqual([
      ['pensja', 'income'],
      ['800', 'income'],
      ['prad', 'regular', 'Dom i media', false],
      ['nadplata', 'savings', 'Kredyt', false],
      ['oszcz', 'savings', 'Oszczędności', false],
      ['biuro', 'business', 'Działalność', false],
      ['dzialalnosc', 'business', 'Działalność', false],
      ['kons', 'savings', 'Raty', false],
      ['nieznana', 'regular', 'Inne', false],
      ['ppk', 'tracker'],
    ])
    // Pozostałe pola kategorii bez zmian; nowe pola dostają domyślne wartości.
    expect(categories.find((c) => c.id === 'nieznana')).toMatchObject({
      name: 'hobby',
      archived: true,
      defaultAmount: 5000,
      method: 'manual',
      variable: false,
      deletedAt: null,
    })
  })

  it('obliczenia identyczne przed i po migracji; wpisy dostają planned = amount', async () => {
    await createLegacyDb()
    const db = new BudgetDatabase(name)
    const repo = new DexieBudgetRepository(db)
    const [categories, entries, budgets] = await Promise.all([
      repo.listCategories(),
      repo.listEntries(2026),
      repo.listMonthBudgets(2026),
    ])
    db.close()

    const normalizedEntries = legacyEntries.map((e) => ({ ...e, planned: e.amount, deletedAt: null }))
    expect(entries.sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      normalizedEntries.sort((a, b) => a.id.localeCompare(b.id)),
    )
    expect(budgets).toEqual(legacyBudgets.map((b) => ({ ...b, deletedAt: null })))
    const summary = yearSummary(2026, entries, categories, budgets)
    expect(summary.months.slice(0, 2)).toEqual(EXPECTED)
  })

  it('nowa baza dostaje domyślne grupy i ustawienia od razu', async () => {
    name = `fresh-${Math.random()}`
    const db = new BudgetDatabase(name)
    const repo = new DexieBudgetRepository(db)
    const groups = await repo.listGroups()
    const settings = await repo.getSettings()
    db.close()
    expect(groups).toHaveLength(12)
    expect(settings.safetyBuffer).toBe(2500_00)
  })
})
