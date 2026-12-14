import { Dexie } from 'dexie'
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
    const [entry] = await this.upsertEntries([input])
    return entry!
  }

  async upsertEntries(inputs: readonly EntryInput[]): Promise<Entry[]> {
    for (const input of inputs) {
      assertMonth(input.month)
      assertAmount(input.amount)
    }
    return this.db.transaction('rw', this.db.entries, async () => {
      const existing = await this.db.entries
        .where('[categoryId+year+month]')
        .anyOf(inputs.map((i) => [i.categoryId, i.year, i.month]))
        .toArray()
      const idByKey = new Map(existing.map((e) => [entryKey(e), e.id]))
      const updatedAt = this.now()
      const entries = inputs.map((input): Entry => {
        const key = entryKey(input)
        const id = idByKey.get(key) ?? this.newId()
        idByKey.set(key, id) // duplikat w jednym wywołaniu nadpisuje ten sam rekord
        return { ...input, id, updatedAt }
      })
      await this.db.entries.bulkPut(entries)
      return entries
    })
  }

  async deleteEntry(id: Id): Promise<void> {
    await this.db.entries.delete(id)
  }

  async restoreEntry(entry: Entry): Promise<Entry> {
    assertMonth(entry.month)
    assertAmount(entry.amount)
    const restored: Entry = { ...entry, updatedAt: this.now() }
    await this.db.entries.add(restored)
    return restored
  }

  async lastEntryBefore(categoryId: Id, year: number, month: Month): Promise<Entry | undefined> {
    return this.db.entries
      .where('[categoryId+year+month]')
      .between([categoryId, Dexie.minKey, Dexie.minKey], [categoryId, year, month], true, false)
      .last()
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

const entryKey = (e: Pick<Entry, 'categoryId' | 'year' | 'month'>) => `${e.categoryId}|${e.year}|${e.month}`
