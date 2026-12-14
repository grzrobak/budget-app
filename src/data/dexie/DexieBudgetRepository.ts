import { Dexie } from 'dexie'
import type { Grosze } from '../../domain/money'
import type { Category, Entry, Group, Id, Month, MonthBudget, Timestamp } from '../../domain/types'
import {
  assertAmount,
  assertMonth,
  type BackupData,
  type BudgetRepository,
  type CategoryInput,
  type EntryInput,
  type GroupInput,
  type MonthBudgetInput,
  type MonthsDataCount,
  type YearMonthKey,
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

  async listGroups(): Promise<Group[]> {
    return this.db.groups.orderBy('order').toArray()
  }

  async saveGroup(input: GroupInput): Promise<Group> {
    if (!/^#[0-9a-fA-F]{6}$/.test(input.color)) throw new Error(`Niepoprawny kolor: ${input.color}`)
    const group: Group = { ...input, id: input.id ?? this.newId(), updatedAt: this.now() }
    await this.db.groups.put(group)
    return group
  }

  async deleteGroup(id: Id, moveToGroupId: Id): Promise<number> {
    if (id === moveToGroupId) throw new Error('Nie można przenieść kategorii do usuwanej grupy.')
    return this.db.transaction('rw', this.db.groups, this.db.categories, async () => {
      if (!(await this.db.groups.get(moveToGroupId))) throw new Error('Grupa docelowa nie istnieje.')
      const now = this.now()
      const moved = await this.db.categories
        .filter((c) => c.kind === 'expense' && c.groupId === id)
        .modify({ groupId: moveToGroupId, updatedAt: now } as Partial<Category>)
      await this.db.groups.delete(id)
      return moved
    })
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

  /** Wpisy i budżety z podanych miesięcy (wewnątrz bieżącej transakcji, jeśli jest). */
  private async monthsData(months: readonly YearMonthKey[]) {
    const keys = new Set(months.map(monthKey))
    const years = [...new Set(months.map((m) => m.year))]
    const entries = (await this.db.entries.where('year').anyOf(years).toArray()).filter((e) => keys.has(monthKey(e)))
    const budgets = (await this.db.monthBudgets.where('year').anyOf(years).toArray()).filter((b) =>
      keys.has(monthKey(b)),
    )
    return { entries, budgets }
  }

  async countMonthsData(months: readonly YearMonthKey[]): Promise<MonthsDataCount> {
    const { entries, budgets } = await this.monthsData(months)
    return { entries: entries.length, budgets: budgets.length }
  }

  async replaceMonths(
    months: readonly YearMonthKey[],
    entryInputs: readonly EntryInput[],
    budgetInputs: readonly MonthBudgetInput[],
  ) {
    const keys = new Set(months.map(monthKey))
    for (const x of [...entryInputs, ...budgetInputs]) {
      assertMonth(x.month)
      assertAmount(x.amount)
      if (!keys.has(monthKey(x))) throw new RangeError(`Wpis spoza zastępowanych miesięcy: ${monthKey(x)}`)
    }
    return this.db.transaction('rw', this.db.entries, this.db.monthBudgets, async () => {
      const old = await this.monthsData(months)
      await this.db.entries.bulkDelete(old.entries.map((e) => e.id))
      await this.db.monthBudgets.bulkDelete(old.budgets.map((b) => b.id))

      const updatedAt = this.now()
      const byKey = new Map<string, Entry>()
      for (const input of entryInputs) {
        const key = entryKey(input)
        byKey.set(key, { ...input, id: byKey.get(key)?.id ?? this.newId(), updatedAt })
      }
      const budgetsByMonth = new Map<string, MonthBudget>()
      for (const b of budgetInputs) {
        const key = monthKey(b)
        budgetsByMonth.set(key, { ...b, id: budgetsByMonth.get(key)?.id ?? this.newId(), updatedAt })
      }
      const entries = [...byKey.values()]
      const budgets = [...budgetsByMonth.values()]
      await this.db.entries.bulkAdd(entries)
      await this.db.monthBudgets.bulkAdd(budgets)
      return { deleted: { entries: old.entries.length, budgets: old.budgets.length }, entries, budgets }
    })
  }

  async createYearPlan(
    categories: readonly CategoryInput[],
    entries: readonly EntryInput[],
    budgets: readonly MonthBudgetInput[],
  ): Promise<void> {
    await this.db.transaction('rw', this.db.categories, this.db.entries, this.db.monthBudgets, async () => {
      for (const c of categories) await this.saveCategory(c)
      await this.upsertEntries(entries)
      for (const b of budgets) await this.setMonthBudget(b.year, b.month, b.amount)
    })
  }

  async importAll(data: BackupData): Promise<void> {
    const tables = [this.db.groups, this.db.categories, this.db.entries, this.db.monthBudgets]
    await this.db.transaction('rw', tables, async () => {
      await Promise.all(tables.map((t) => t.clear()))
      await this.db.groups.bulkAdd(data.groups)
      await this.db.categories.bulkAdd(data.categories)
      await this.db.entries.bulkAdd(data.entries)
      await this.db.monthBudgets.bulkAdd(data.monthBudgets)
    })
  }

  async exportAll(): Promise<BackupData> {
    return this.db.transaction('r', [this.db.groups, this.db.categories, this.db.entries, this.db.monthBudgets], async () => ({
      format: 'budget-app-backup' as const,
      version: 2 as const,
      exportedAt: new Date(this.now()).toISOString(),
      groups: await this.db.groups.orderBy('order').toArray(),
      categories: await this.db.categories.orderBy('order').toArray(),
      entries: await this.db.entries.toArray(),
      monthBudgets: await this.db.monthBudgets.toArray(),
    }))
  }
}

const entryKey = (e: Pick<Entry, 'categoryId' | 'year' | 'month'>) => `${e.categoryId}|${e.year}|${e.month}`

const monthKey = (x: YearMonthKey) => `${x.year}-${x.month}`
