import { Dexie, type EntityTable } from 'dexie'
import { createDefaultGroups, migrateCategory, type LegacyCategory } from '../../domain/groups'
import type { Account, Category, Entry, Goal, Group, MonthBudget, PlanRule, Settings, Snapshot, Withdrawal } from '../../domain/types'
import { defaultSettings } from '../repository'

export class BudgetDatabase extends Dexie {
  categories!: EntityTable<Category, 'id'>
  entries!: EntityTable<Entry, 'id'>
  monthBudgets!: EntityTable<MonthBudget, 'id'>
  groups!: EntityTable<Group, 'id'>
  planRules!: EntityTable<PlanRule, 'id'>
  accounts!: EntityTable<Account, 'id'>
  snapshots!: EntityTable<Snapshot, 'id'>
  withdrawals!: EntityTable<Withdrawal, 'id'>
  goals!: EntityTable<Goal, 'id'>
  settings!: EntityTable<Settings, 'id'>

  constructor(name = 'budget') {
    super(name)
    // Klucz główny `id` to UUID nadawany przez aplikację (nie autoincrement) – stabilny przy synchronizacji.
    // `&[...]` = unikalny indeks złożony.
    // Zmiana schematu = nowa wersja poniżej; istniejących wersji nie edytujemy.
    this.version(1).stores({
      categories: 'id, order, updatedAt',
      entries: 'id, &[categoryId+year+month], year, updatedAt',
      monthBudgets: 'id, &[year+month], year, updatedAt',
    })

    // v2: grupy prezentacji. Wydatki: `group` → `accounting` (bez zmian w obliczeniach)
    // i `groupId` wg domyślnego mapowania nazw (nieznane → „Inne”).
    this.version(2)
      .stores({ groups: 'id, order, updatedAt' })
      .upgrade(async (tx) => {
        const groups = createDefaultGroups(() => crypto.randomUUID(), Date.now())
        await tx.table<Group>('groups').bulkAdd(groups)
        await tx
          .table<LegacyCategory | Category>('categories')
          .toCollection()
          .modify((category, ref) => {
            ref.value = migrateCategory(category, groups)
          })
      })

    // v3: model danych v2. Entry dostaje `planned` (= `amount` dla starych wpisów), kategorie
    // `method`/`variable`, wszystkie rekordy `deletedAt` (soft delete), dochodzą reguły planu,
    // konta, snapshoty, wypłaty, cele i ustawienia.
    // Unikalne indeksy komórek znikają: nagrobek i nowy wpis mogą mieć ten sam klucz.
    this.version(3)
      .stores({
        categories: 'id, order, updatedAt, deletedAt',
        entries: 'id, [categoryId+year+month], year, updatedAt, deletedAt',
        monthBudgets: 'id, [year+month], year, updatedAt, deletedAt',
        groups: 'id, order, updatedAt, deletedAt',
        planRules: 'id, categoryId, updatedAt, deletedAt',
        accounts: 'id, updatedAt, deletedAt',
        snapshots: 'id, accountId, [accountId+year+month], year, updatedAt, deletedAt',
        withdrawals: 'id, accountId, year, updatedAt, deletedAt',
        goals: 'id, year, updatedAt, deletedAt',
        settings: 'id, updatedAt, deletedAt',
      })
      .upgrade(async (tx) => {
        const now = Date.now()
        await tx
          .table<Entry>('entries')
          .toCollection()
          .modify((entry) => {
            entry.planned = entry.planned ?? entry.amount
            entry.deletedAt = entry.deletedAt ?? null
          })
        await tx
          .table<Category>('categories')
          .toCollection()
          .modify((category) => {
            category.method = category.method ?? 'manual'
            category.variable = category.variable ?? false
            category.deletedAt = category.deletedAt ?? null
          })
        for (const table of ['groups', 'monthBudgets'] as const) {
          await tx
            .table(table)
            .toCollection()
            .modify((record) => {
              record.deletedAt = record.deletedAt ?? null
            })
        }
        await tx.table<Settings>('settings').add(defaultSettings(now))
      })

    // Nowa, pusta baza: od razu domyślne grupy i ustawienia.
    this.on('populate', (tx) => {
      const now = Date.now()
      void tx.table<Group>('groups').bulkAdd(createDefaultGroups(() => crypto.randomUUID(), now))
      void tx.table<Settings>('settings').add(defaultSettings(now))
    })
  }
}
