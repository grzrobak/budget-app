import { Dexie, type EntityTable } from 'dexie'
import type { Category, Entry, MonthBudget } from '../../domain/types'

export class BudgetDatabase extends Dexie {
  categories!: EntityTable<Category, 'id'>
  entries!: EntityTable<Entry, 'id'>
  monthBudgets!: EntityTable<MonthBudget, 'id'>

  constructor(name = 'budget') {
    super(name)
    // Klucz główny `id` to UUID nadawany przez aplikację (nie autoincrement) – stabilny przy synchronizacji.
    // `&[...]` = unikalny indeks złożony.
    this.version(1).stores({
      categories: 'id, order, updatedAt',
      entries: 'id, &[categoryId+year+month], year, updatedAt',
      monthBudgets: 'id, &[year+month], year, updatedAt',
    })
  }
}
