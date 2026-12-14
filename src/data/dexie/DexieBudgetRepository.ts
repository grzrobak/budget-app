import type { Grosze } from '../../domain/money'
import type { Category, Entry, Id, Month, MonthBudget, Timestamp } from '../../domain/types'
import {
  assertAmount,
  assertMonth,
  type BudgetRepository,
  type CategoryInput,
  type EntryInput,
} from '../repository'
import type { BudgetDatabase } from './db'

export interface RepositoryOptions {
  now?: () => Timestamp
  newId?: () => Id
}

export class DexieBudgetRepository implements BudgetRepository {
  private readonly now: () => Timestamp
  private readonly newId: () => Id

  constructor(
    private readonly db: BudgetDatabase,
    options: RepositoryOptions = {},
  ) {
    this.now = options.now ?? Date.now
    this.newId = options.newId ?? (() => crypto.randomUUID())
  }

  async listCategories(): Promise<Category[]> {
    return this.db.categories.orderBy('order').toArray()
  }

  async saveCategory(input: CategoryInput): Promise<Category> {
    assertAmount(input.defaultAmount)
    const category = { ...input, id: input.id ?? this.newId(), updatedAt: this.now() } as Category
    await this.db.categories.put(category)
    return category
  }

  async listEntries(year: number): Promise<Entry[]> {
    return this.db.entries.where('year').equals(year).toArray()
  }

  async upsertEntry(input: EntryInput): Promise<Entry> {
    assertMonth(input.month)
    assertAmount(input.amount)
    return this.db.transaction('rw', this.db.entries, async () => {
      const existing = await this.db.entries
        .where('[categoryId+year+month]')
        .equals([input.categoryId, input.year, input.month])
        .first()
      const entry: Entry = { ...input, id: existing?.id ?? this.newId(), updatedAt: this.now() }
      await this.db.entries.put(entry)
      return entry
    })
  }

  async listMonthBudgets(year: number): Promise<MonthBudget[]> {
    return this.db.monthBudgets.where('year').equals(year).sortBy('month')
  }

  async setMonthBudget(year: number, month: Month, amount: Grosze): Promise<MonthBudget> {
    assertMonth(month)
    assertAmount(amount)
    return this.db.transaction('rw', this.db.monthBudgets, async () => {
      const existing = await this.db.monthBudgets.where('[year+month]').equals([year, month]).first()
      const budget: MonthBudget = { id: existing?.id ?? this.newId(), year, month, amount, updatedAt: this.now() }
      await this.db.monthBudgets.put(budget)
      return budget
    })
  }
}
