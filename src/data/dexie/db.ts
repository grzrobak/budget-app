import { Dexie, type EntityTable } from 'dexie'
import { createDefaultGroups, migrateCategory, type LegacyCategory } from '../../domain/groups'
import type { Category, Entry, Group, MonthBudget } from '../../domain/types'

export class BudgetDatabase extends Dexie {
  categories!: EntityTable<Category, 'id'>
  entries!: EntityTable<Entry, 'id'>
  monthBudgets!: EntityTable<MonthBudget, 'id'>
  groups!: EntityTable<Group, 'id'>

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

    // Nowa, pusta baza: od razu domyślne grupy.
    this.on('populate', (tx) => {
      void tx.table<Group>('groups').bulkAdd(createDefaultGroups(() => crypto.randomUUID(), Date.now()))
    })
  }
}
