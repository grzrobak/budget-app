import { Dexie, type Table } from 'dexie'
import type { Grosze } from '../../domain/money'
import type {
  Account,
  Category,
  Entry,
  Goal,
  Group,
  Id,
  Month,
  MonthBudget,
  PlanRule,
  Settings,
  Snapshot,
  SyncMeta,
  Timestamp,
  Withdrawal,
} from '../../domain/types'
import {
  assertAmount,
  assertMonth,
  defaultSettings,
  type AccountInput,
  type BackupData,
  type BudgetRepository,
  type CategoryInput,
  type ChangeListener,
  type EntryInput,
  type GoalInput,
  type GroupInput,
  type MonthBudgetInput,
  type MonthsDataCount,
  type PlanRuleInput,
  type SettingsInput,
  type SnapshotInput,
  type SyncData,
  type WithdrawalInput,
  type YearMonthKey,
} from '../repository'
import type { BudgetDatabase } from './db'

export interface RepositoryOptions {
  now?: () => Timestamp
  newId?: () => Id
}

/** Aktywny rekord (bez nagrobka). */
const isLive = (record: { deletedAt?: Timestamp | null }): boolean => !record.deletedAt

/** Spośród rekordów o tym samym kluczu: aktywny, a gdy go nie ma – najnowszy nagrobek (do wskrzeszenia). */
const pickExisting = <T extends { deletedAt?: Timestamp | null; updatedAt: Timestamp }>(
  records: readonly T[],
): T | undefined => records.find(isLive) ?? [...records].sort((a, b) => b.updatedAt - a.updatedAt)[0]

/** Oznacza nagrobkami rekordy tabeli, których nie ma na liście `records` (przywracanie kopii). */
async function tombstoneMissing<T extends SyncMeta, TInsert>(
  table: Table<T, Id, TInsert>,
  records: readonly { id: Id }[],
  now: Timestamp,
): Promise<void> {
  const keep = new Set(records.map((r) => r.id))
  await table.toCollection().modify((record) => {
    if (!keep.has(record.id)) {
      record.deletedAt = now
      record.updatedAt = now
    }
  })
}

/** Powtórzone id w kopii zapasowej to błąd – inaczej ostatni rekord po cichu wygrałby. */
function assertUniqueIds(records: readonly { id: Id }[], what: string): void {
  const ids = new Set<Id>()
  for (const record of records) {
    if (ids.has(record.id)) throw new Error(`Kopia zapasowa: powtórzone id w „${what}” (${record.id}).`)
    ids.add(record.id)
  }
}

export class DexieBudgetRepository implements BudgetRepository {
  private readonly now: () => Timestamp
  private readonly newId: () => Id
  private readonly listeners = new Set<ChangeListener>()

  constructor(
    private readonly db: BudgetDatabase,
    options: RepositoryOptions = {},
  ) {
    this.now = options.now ?? Date.now
    this.newId = options.newId ?? (() => crypto.randomUUID())
    // Każdy zapis do bazy (także import i miękkie usunięcie) budzi słuchaczy zmian –
    // z tego korzysta kolejka synchronizacji i odświeżanie ekranów.
    for (const name of [
      'groups',
      'categories',
      'entries',
      'monthBudgets',
      'planRules',
      'accounts',
      'snapshots',
      'withdrawals',
      'goals',
      'settings',
    ]) {
      const table = this.db.table(name)
      const notify = () => {
        setTimeout(() => this.changed(), 0)
      }
      table.hook('creating', notify)
      table.hook('updating', notify)
      table.hook('deleting', notify)
    }
  }

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private changed(): void {
    for (const listener of this.listeners) listener()
  }

  async listCategories(): Promise<Category[]> {
    return (await this.db.categories.orderBy('order').toArray()).filter(isLive)
  }

  async saveCategory(input: CategoryInput): Promise<Category> {
    assertAmount(input.defaultAmount)
    const existing = input.id ? await this.db.categories.get(input.id) : undefined
    const category = {
      ...input,
      id: input.id ?? this.newId(),
      method: input.method ?? existing?.method ?? 'manual',
      variable: input.variable ?? existing?.variable ?? false,
      updatedAt: this.now(),
      deletedAt: null,
    } as Category
    await this.db.categories.put(category)
    return category
  }

  async listGroups(): Promise<Group[]> {
    return (await this.db.groups.orderBy('order').toArray()).filter(isLive)
  }

  async saveGroup(input: GroupInput): Promise<Group> {
    if (!/^#[0-9a-fA-F]{6}$/.test(input.color)) throw new Error(`Niepoprawny kolor: ${input.color}`)
    const group: Group = { ...input, id: input.id ?? this.newId(), updatedAt: this.now(), deletedAt: null }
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
      await this.db.groups.update(id, { deletedAt: now, updatedAt: now })
      return moved
    })
  }

  async listEntries(year: number): Promise<Entry[]> {
    return (await this.db.entries.where('year').equals(year).toArray()).filter(isLive)
  }

  async upsertEntry(input: EntryInput): Promise<Entry> {
    const [entry] = await this.upsertEntries([input])
    return entry!
  }

  async upsertEntries(inputs: readonly EntryInput[]): Promise<Entry[]> {
    for (const input of inputs) {
      assertMonth(input.month)
      assertAmount(input.amount)
      if (input.planned !== undefined) assertAmount(input.planned)
    }
    return this.db.transaction('rw', this.db.entries, async () => {
      const existing = await this.db.entries
        .where('[categoryId+year+month]')
        .anyOf(inputs.map((i) => [i.categoryId, i.year, i.month]))
        .toArray()
      const grouped = new Map<string, Entry[]>()
      for (const entry of existing) {
        const key = entryKey(entry)
        grouped.set(key, [...(grouped.get(key) ?? []), entry])
      }
      const byKey = new Map([...grouped].map(([key, list]) => [key, pickExisting(list)!]))
      const updatedAt = this.now()
      const entries = inputs.map((input): Entry => {
        const key = entryKey(input)
        const previous = byKey.get(key)
        const planned =
          input.planned ?? (previous && !previous.deletedAt ? previous.planned : undefined) ?? input.amount
        const entry: Entry = { ...input, planned, id: previous?.id ?? this.newId(), updatedAt, deletedAt: null }
        byKey.set(key, entry) // duplikat w jednym wywołaniu nadpisuje ten sam rekord
        return entry
      })
      await this.db.entries.bulkPut(entries)
      return entries
    })
  }

  async deleteEntry(id: Id): Promise<void> {
    const now = this.now()
    await this.db.entries.update(id, { deletedAt: now, updatedAt: now })
  }

  async restoreEntry(entry: Entry): Promise<Entry> {
    assertMonth(entry.month)
    assertAmount(entry.amount)
    assertAmount(entry.planned)
    const restored: Entry = { ...entry, deletedAt: null, updatedAt: this.now() }
    await this.db.entries.put(restored)
    return restored
  }

  async lastEntryBefore(categoryId: Id, year: number, month: Month): Promise<Entry | undefined> {
    return this.db.entries
      .where('[categoryId+year+month]')
      .between([categoryId, Dexie.minKey, Dexie.minKey], [categoryId, year, month], true, false)
      .filter(isLive)
      .last()
  }

  async listMonthBudgets(year: number): Promise<MonthBudget[]> {
    return (await this.db.monthBudgets.where('year').equals(year).sortBy('month')).filter(isLive)
  }

  async setMonthBudget(year: number, month: Month, amount: Grosze): Promise<MonthBudget> {
    assertMonth(month)
    assertAmount(amount)
    return this.db.transaction('rw', this.db.monthBudgets, async () => {
      const existing = pickExisting(
        await this.db.monthBudgets.where('[year+month]').equals([year, month]).toArray(),
      )
      const budget: MonthBudget = {
        id: existing?.id ?? this.newId(),
        year,
        month,
        amount,
        updatedAt: this.now(),
        deletedAt: null,
      }
      await this.db.monthBudgets.put(budget)
      return budget
    })
  }

  /** Aktywne wpisy i budżety z podanych miesięcy (wewnątrz bieżącej transakcji, jeśli jest). */
  private async monthsData(months: readonly YearMonthKey[]) {
    const keys = new Set(months.map(monthKey))
    const years = [...new Set(months.map((m) => m.year))]
    const entries = (await this.db.entries.where('year').anyOf(years).toArray()).filter(
      (e) => !e.deletedAt && keys.has(monthKey(e)),
    )
    const budgets = (await this.db.monthBudgets.where('year').anyOf(years).toArray()).filter(
      (b) => !b.deletedAt && keys.has(monthKey(b)),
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
    for (const entry of entryInputs) if (entry.planned !== undefined) assertAmount(entry.planned)
    return this.db.transaction('rw', this.db.entries, this.db.monthBudgets, async () => {
      const old = await this.monthsData(months)
      const now = this.now()
      await this.db.entries.bulkPut(old.entries.map((e) => ({ ...e, deletedAt: now, updatedAt: now })))
      await this.db.monthBudgets.bulkPut(old.budgets.map((b) => ({ ...b, deletedAt: now, updatedAt: now })))

      const byKey = new Map<string, Entry>()
      for (const input of entryInputs) {
        const key = entryKey(input)
        const previous = byKey.get(key)
        byKey.set(key, {
          ...input,
          planned: input.planned ?? previous?.planned ?? input.amount,
          id: previous?.id ?? this.newId(),
          updatedAt: now,
          deletedAt: null,
        })
      }
      const budgetsByMonth = new Map<string, MonthBudget>()
      for (const b of budgetInputs) {
        const key = monthKey(b)
        budgetsByMonth.set(key, {
          ...b,
          id: budgetsByMonth.get(key)?.id ?? this.newId(),
          updatedAt: now,
          deletedAt: null,
        })
      }
      const entries = [...byKey.values()]
      const budgets = [...budgetsByMonth.values()]
      await this.db.entries.bulkAdd(entries)
      await this.db.monthBudgets.bulkAdd(budgets)
      return { deleted: { entries: old.entries.length, budgets: old.budgets.length }, entries, budgets }
    })
  }

  async listPlanRules(): Promise<PlanRule[]> {
    return (await this.db.planRules.toArray()).filter(isLive)
  }

  async savePlanRule(input: PlanRuleInput): Promise<PlanRule> {
    assertAmount(input.amount)
    for (const month of input.months) assertMonth(month)
    const rule: PlanRule = { ...input, id: input.id ?? this.newId(), updatedAt: this.now(), deletedAt: null }
    await this.db.planRules.put(rule)
    return rule
  }

  async deletePlanRule(id: Id): Promise<void> {
    const now = this.now()
    await this.db.planRules.update(id, { deletedAt: now, updatedAt: now })
  }

  async listAccounts(): Promise<Account[]> {
    const accounts = (await this.db.accounts.toArray()).filter(isLive)
    return accounts.sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  }

  async saveAccount(input: AccountInput): Promise<Account> {
    assertAmount(input.monthlyDelta)
    const account: Account = { ...input, id: input.id ?? this.newId(), updatedAt: this.now(), deletedAt: null }
    await this.db.accounts.put(account)
    return account
  }

  async deleteAccount(id: Id): Promise<void> {
    const now = this.now()
    await this.db.accounts.update(id, { deletedAt: now, updatedAt: now })
  }

  async listSnapshots(year: number): Promise<Snapshot[]> {
    const snapshots = (await this.db.snapshots.where('year').equals(year).toArray()).filter(isLive)
    return snapshots.sort((a, b) => a.month - b.month || a.accountId.localeCompare(b.accountId))
  }

  async saveSnapshot(input: SnapshotInput): Promise<Snapshot> {
    assertMonth(input.month)
    assertAmount(input.value)
    return this.db.transaction('rw', this.db.snapshots, async () => {
      const existing = pickExisting(
        await this.db.snapshots
          .where('[accountId+year+month]')
          .equals([input.accountId, input.year, input.month])
          .toArray(),
      )
      const snapshot: Snapshot = {
        ...input,
        id: existing?.id ?? this.newId(),
        updatedAt: this.now(),
        deletedAt: null,
      }
      await this.db.snapshots.put(snapshot)
      return snapshot
    })
  }

  async deleteSnapshot(id: Id): Promise<void> {
    const now = this.now()
    await this.db.snapshots.update(id, { deletedAt: now, updatedAt: now })
  }

  async listWithdrawals(year: number): Promise<Withdrawal[]> {
    const withdrawals = (await this.db.withdrawals.where('year').equals(year).toArray()).filter(isLive)
    return withdrawals.sort((a, b) => a.month - b.month || a.accountId.localeCompare(b.accountId))
  }

  async saveWithdrawal(input: WithdrawalInput): Promise<Withdrawal> {
    assertMonth(input.month)
    assertAmount(input.amount)
    const withdrawal: Withdrawal = {
      ...input,
      id: input.id ?? this.newId(),
      updatedAt: this.now(),
      deletedAt: null,
    }
    await this.db.withdrawals.put(withdrawal)
    return withdrawal
  }

  async deleteWithdrawal(id: Id): Promise<void> {
    const now = this.now()
    await this.db.withdrawals.update(id, { deletedAt: now, updatedAt: now })
  }

  async listGoals(year: number): Promise<Goal[]> {
    return (await this.db.goals.where('year').equals(year).toArray()).filter(isLive)
  }

  async saveGoal(input: GoalInput): Promise<Goal> {
    assertAmount(input.target)
    const goal: Goal = { ...input, id: input.id ?? this.newId(), updatedAt: this.now(), deletedAt: null }
    await this.db.goals.put(goal)
    return goal
  }

  async deleteGoal(id: Id): Promise<void> {
    const now = this.now()
    await this.db.goals.update(id, { deletedAt: now, updatedAt: now })
  }

  async getSettings(): Promise<Settings> {
    return pickExisting(await this.db.settings.toArray()) ?? defaultSettings()
  }

  async saveSettings(input: SettingsInput): Promise<Settings> {
    assertAmount(input.safetyBuffer)
    const existing = pickExisting(await this.db.settings.toArray())
    const settings: Settings = {
      id: existing?.id ?? defaultSettings().id,
      safetyBuffer: input.safetyBuffer,
      updatedAt: this.now(),
      deletedAt: null,
    }
    await this.db.settings.put(settings)
    return settings
  }

  async exportSyncData(): Promise<SyncData> {
    const [groups, categories, entries, monthBudgets, planRules, accounts, snapshots, withdrawals, goals, settings] =
      await Promise.all([
        this.db.groups.toArray(),
        this.db.categories.toArray(),
        this.db.entries.toArray(),
        this.db.monthBudgets.toArray(),
        this.db.planRules.toArray(),
        this.db.accounts.toArray(),
        this.db.snapshots.toArray(),
        this.db.withdrawals.toArray(),
        this.db.goals.toArray(),
        this.db.settings.toArray(),
      ])
    return { groups, categories, entries, monthBudgets, planRules, accounts, snapshots, withdrawals, goals, settings } as unknown as SyncData
  }

  async importSyncData(
    data: SyncData,
    { replace = false, purgeTombstonesBefore }: { replace?: boolean; purgeTombstonesBefore?: Timestamp } = {},
  ): Promise<void> {
    const tables = [
      this.db.groups,
      this.db.categories,
      this.db.entries,
      this.db.monthBudgets,
      this.db.planRules,
      this.db.accounts,
      this.db.snapshots,
      this.db.withdrawals,
      this.db.goals,
      this.db.settings,
    ]
    await this.db.transaction('rw', tables, async () => {
      if (replace) await Promise.all(tables.map((table) => table.clear()))
      await this.db.groups.bulkPut(data.groups as unknown as Group[])
      await this.db.categories.bulkPut(data.categories as unknown as Category[])
      await this.db.entries.bulkPut(data.entries as unknown as Entry[])
      await this.db.monthBudgets.bulkPut(data.monthBudgets as unknown as MonthBudget[])
      await this.db.planRules.bulkPut(data.planRules as unknown as PlanRule[])
      await this.db.accounts.bulkPut(data.accounts as unknown as Account[])
      await this.db.snapshots.bulkPut(data.snapshots as unknown as Snapshot[])
      await this.db.withdrawals.bulkPut(data.withdrawals as unknown as Withdrawal[])
      await this.db.goals.bulkPut(data.goals as unknown as Goal[])
      await this.db.settings.bulkPut(data.settings as unknown as Settings[])
      if (purgeTombstonesBefore !== undefined) {
        // Nagrobki po 90 dniach nie są już potrzebne – to jedyne fizyczne usunięcie i dotyczy metadanych.
        for (const name of [
          'groups',
          'categories',
          'entries',
          'monthBudgets',
          'planRules',
          'accounts',
          'snapshots',
          'withdrawals',
          'goals',
          'settings',
        ]) {
          await this.db
            .table(name)
            .filter((record: SyncMeta) => Boolean(record.deletedAt) && (record.deletedAt as number) < purgeTombstonesBefore)
            .delete()
        }
      }
    })
    this.changed()
  }

  async createYearPlan(
    categories: readonly CategoryInput[],
    entries: readonly EntryInput[],
    budgets: readonly MonthBudgetInput[],
    extras: {
      planRules?: readonly PlanRuleInput[]
      goals?: readonly GoalInput[]
      settings?: SettingsInput
    } = {},
  ): Promise<void> {
    await this.db.transaction(
      'rw',
      [
        this.db.categories,
        this.db.entries,
        this.db.monthBudgets,
        this.db.planRules,
        this.db.goals,
        this.db.settings,
      ],
      async () => {
        for (const c of categories) await this.saveCategory(c)
        await this.upsertEntries(entries)
        for (const b of budgets) await this.setMonthBudget(b.year, b.month, b.amount)
        for (const rule of extras.planRules ?? []) await this.savePlanRule(rule)
        for (const goal of extras.goals ?? []) await this.saveGoal(goal)
        if (extras.settings) await this.saveSettings(extras.settings)
      },
    )
  }

  async importAll(data: BackupData): Promise<void> {
    assertUniqueIds(data.groups, 'grupy')
    assertUniqueIds(data.categories, 'kategorie')
    assertUniqueIds(data.entries, 'wpisy')
    assertUniqueIds(data.monthBudgets, 'budżety')
    assertUniqueIds(data.planRules, 'reguły planu')
    assertUniqueIds(data.accounts, 'konta')
    assertUniqueIds(data.snapshots, 'stany kont')
    assertUniqueIds(data.withdrawals, 'wypłaty')
    assertUniqueIds(data.goals, 'cele')
    const tables = [
      this.db.groups,
      this.db.categories,
      this.db.entries,
      this.db.monthBudgets,
      this.db.planRules,
      this.db.accounts,
      this.db.snapshots,
      this.db.withdrawals,
      this.db.goals,
      this.db.settings,
    ]
    await this.db.transaction('rw', tables, async () => {
      const now = this.now()
      await tombstoneMissing(this.db.groups, data.groups, now)
      await tombstoneMissing(this.db.categories, data.categories, now)
      await tombstoneMissing(this.db.entries, data.entries, now)
      await tombstoneMissing(this.db.monthBudgets, data.monthBudgets, now)
      await tombstoneMissing(this.db.planRules, data.planRules, now)
      await tombstoneMissing(this.db.accounts, data.accounts, now)
      await tombstoneMissing(this.db.snapshots, data.snapshots, now)
      await tombstoneMissing(this.db.withdrawals, data.withdrawals, now)
      await tombstoneMissing(this.db.goals, data.goals, now)
      await tombstoneMissing(this.db.settings, [data.settings], now)

      await this.db.groups.bulkPut(data.groups)
      await this.db.categories.bulkPut(data.categories)
      await this.db.entries.bulkPut(data.entries)
      await this.db.monthBudgets.bulkPut(data.monthBudgets)
      await this.db.planRules.bulkPut(data.planRules)
      await this.db.accounts.bulkPut(data.accounts)
      await this.db.snapshots.bulkPut(data.snapshots)
      await this.db.withdrawals.bulkPut(data.withdrawals)
      await this.db.goals.bulkPut(data.goals)
      await this.db.settings.put(data.settings)
    })
  }

  async exportAll(): Promise<BackupData> {
    const tables = [
      this.db.groups,
      this.db.categories,
      this.db.entries,
      this.db.monthBudgets,
      this.db.planRules,
      this.db.accounts,
      this.db.snapshots,
      this.db.withdrawals,
      this.db.goals,
      this.db.settings,
    ]
    return this.db.transaction('r', tables, async () => ({
      format: 'budget-app-backup' as const,
      version: 3 as const,
      exportedAt: new Date(this.now()).toISOString(),
      groups: (await this.db.groups.orderBy('order').toArray()).filter(isLive),
      categories: (await this.db.categories.orderBy('order').toArray()).filter(isLive),
      entries: (await this.db.entries.toArray()).filter(isLive),
      monthBudgets: (await this.db.monthBudgets.toArray()).filter(isLive),
      planRules: (await this.db.planRules.toArray()).filter(isLive),
      accounts: (await this.db.accounts.toArray()).filter(isLive),
      snapshots: (await this.db.snapshots.toArray()).filter(isLive),
      withdrawals: (await this.db.withdrawals.toArray()).filter(isLive),
      goals: (await this.db.goals.toArray()).filter(isLive),
      settings: await this.getSettings(),
    }))
  }
}

const entryKey = (e: Pick<Entry, 'categoryId' | 'year' | 'month'>) => `${e.categoryId}|${e.year}|${e.month}`

const monthKey = (x: YearMonthKey) => `${x.year}-${x.month}`
