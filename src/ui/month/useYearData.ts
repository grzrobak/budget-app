import { useCallback, useEffect, useState } from 'react'
import { repository, type AccountInput, type CategoryInput, type EntryInput, type PlanRuleInput, type SettingsInput, type SnapshotInput, type WithdrawalInput } from '../../data'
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
  Settings,
  Snapshot,
  Withdrawal,
} from '../../domain/types'

export interface YearData {
  categories: Category[]
  groups: Group[]
  entries: Entry[]
  budgets: MonthBudget[]
  goals: Goal[]
  accounts: Account[]
  /** Stany kont z tego i poprzedniego roku (do prognoz celu salda). */
  snapshots: Snapshot[]
  /** Wypłaty z oszczędności z tego i poprzedniego roku. */
  withdrawals: Withdrawal[]
  settings: Settings
  /** Wpisy poprzedniego roku – do „zwykle" (12 miesięcy wstecz) i kolumny poprzedniego roku. */
  previousEntries: Entry[]
  /** Budżety poprzedniego roku – do porównania nadwyżki. */
  previousBudgets: MonthBudget[]
}

const replaceById = <T extends { id: string }>(list: T[], item: T): T[] =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]

/**
 * Dane roku z repozytorium + zapisy, które od razu aktualizują stan lokalny,
 * więc podsumowania przeliczają się natychmiast po każdej zmianie.
 */
export function useYearData(year: number) {
  const [data, setData] = useState<YearData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  // Po synchronizacji z chmury wczytaj rok od nowa.
  useEffect(() => {
    const reload = () => setReloadKey((key) => key + 1)
    window.addEventListener('budget-app:synced', reload)
    return () => window.removeEventListener('budget-app:synced', reload)
  }, [])

  useEffect(() => {
    let cancelled = false
    setData(null)
    Promise.all([
      repository.listCategories(),
      repository.listGroups(),
      repository.listEntries(year),
      repository.listMonthBudgets(year),
      repository.listGoals(year),
      repository.listAccounts(),
      repository.listSnapshots(year - 1),
      repository.listSnapshots(year),
      repository.listWithdrawals(year - 1),
      repository.listWithdrawals(year),
      repository.getSettings(),
      repository.listEntries(year - 1),
      repository.listMonthBudgets(year - 1),
    ])
      .then(
        ([
          categories,
          groups,
          entries,
          budgets,
          goals,
          accounts,
          lastSnapshots,
          snapshots,
          lastWithdrawals,
          withdrawals,
          settings,
          previousEntries,
          previousBudgets,
        ]) => {
          if (cancelled) return
          setData({
            categories,
            groups,
            entries,
            budgets,
            goals,
            accounts,
            snapshots: [...lastSnapshots, ...snapshots],
            withdrawals: [...lastWithdrawals, ...withdrawals],
            settings,
            previousEntries,
            previousBudgets,
          })
        },
      )
      .catch((e: unknown) => {
        if (!cancelled) setError(String(e))
      })
    return () => {
      cancelled = true
    }
  }, [year, reloadKey])

  /** Wykonuje zapis, a błąd pokazuje na ekranie i przekazuje dalej. */
  const run = useCallback(async <T,>(action: () => Promise<T>): Promise<T> => {
    try {
      return await action()
    } catch (e) {
      setError(String(e))
      throw e
    }
  }, [])

  const saveEntry = useCallback(
    (input: EntryInput) =>
      run(async () => {
        const saved = await repository.upsertEntry(input)
        setData((d) => d && { ...d, entries: replaceById(d.entries, saved) })
        return saved
      }),
    [run],
  )

  const saveEntries = useCallback(
    (inputs: readonly EntryInput[]) =>
      run(async () => {
        const saved = await repository.upsertEntries(inputs)
        setData((d) => d && { ...d, entries: saved.reduce(replaceById, d.entries) })
        return saved
      }),
    [run],
  )

  const deleteEntry = useCallback(
    (id: Id) =>
      run(async () => {
        await repository.deleteEntry(id)
        setData((d) => d && { ...d, entries: d.entries.filter((e) => e.id !== id) })
      }),
    [run],
  )

  const restoreEntry = useCallback(
    (entry: Entry) =>
      run(async () => {
        const restored = await repository.restoreEntry(entry)
        setData((d) => d && { ...d, entries: replaceById(d.entries, restored) })
        return restored
      }),
    [run],
  )

  const saveCategory = useCallback(
    (input: CategoryInput) =>
      run(async () => {
        const saved = await repository.saveCategory(input)
        setData((d) => d && { ...d, categories: replaceById(d.categories, saved) })
        return saved
      }),
    [run],
  )

  const saveBudget = useCallback(
    (month: Month, amount: Grosze) =>
      run(async () => {
        const saved = await repository.setMonthBudget(year, month, amount)
        setData((d) => d && { ...d, budgets: replaceById(d.budgets, saved) })
        return saved
      }),
    [run, year],
  )

  const savePlanRule = useCallback(
    (input: PlanRuleInput) =>
      run(async () => {
        const saved = await repository.savePlanRule(input)
        return saved
      }),
    [run],
  )

  const lastEntryBefore = useCallback(
    (categoryId: Id, month: Month) => repository.lastEntryBefore(categoryId, year, month),
    [year],
  )

  /** Wczytuje wpisy dowolnego roku (np. następnego przy rozkładaniu różnicy celu). */
  const loadEntries = useCallback((y: number) => repository.listEntries(y), [])

  const saveAccount = useCallback(
    (input: AccountInput) =>
      run(async () => {
        const saved = await repository.saveAccount(input)
        setData((d) => d && { ...d, accounts: replaceById(d.accounts, saved) })
        return saved
      }),
    [run],
  )

  const saveSnapshot = useCallback(
    (input: SnapshotInput) =>
      run(async () => {
        const saved = await repository.saveSnapshot(input)
        setData((d) => d && { ...d, snapshots: replaceById(d.snapshots, saved) })
        return saved
      }),
    [run],
  )

  const deleteSnapshot = useCallback(
    (id: Id) =>
      run(async () => {
        await repository.deleteSnapshot(id)
        setData((d) => d && { ...d, snapshots: d.snapshots.filter((s) => s.id !== id) })
      }),
    [run],
  )

  const saveWithdrawal = useCallback(
    (input: WithdrawalInput) =>
      run(async () => {
        const saved = await repository.saveWithdrawal(input)
        setData((d) => d && { ...d, withdrawals: replaceById(d.withdrawals, saved) })
        return saved
      }),
    [run],
  )

  const deleteWithdrawal = useCallback(
    (id: Id) =>
      run(async () => {
        await repository.deleteWithdrawal(id)
        setData((d) => d && { ...d, withdrawals: d.withdrawals.filter((w) => w.id !== id) })
      }),
    [run],
  )

  const saveSettings = useCallback(
    (input: SettingsInput) =>
      run(async () => {
        const saved = await repository.saveSettings(input)
        setData((d) => d && { ...d, settings: saved })
        return saved
      }),
    [run],
  )

  return {
    data,
    error,
    saveEntry,
    saveEntries,
    deleteEntry,
    restoreEntry,
    saveCategory,
    saveBudget,
    savePlanRule,
    lastEntryBefore,
    loadEntries,
    saveAccount,
    saveSnapshot,
    deleteSnapshot,
    saveWithdrawal,
    deleteWithdrawal,
    saveSettings,
  }
}
