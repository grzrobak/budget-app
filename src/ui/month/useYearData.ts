import { useCallback, useEffect, useState } from 'react'
import { repository, type CategoryInput, type EntryInput } from '../../data'
import type { Grosze } from '../../domain/money'
import type { Category, Entry, Group, Id, Month, MonthBudget } from '../../domain/types'

export interface YearData {
  categories: Category[]
  groups: Group[]
  entries: Entry[]
  budgets: MonthBudget[]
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
    ])
      .then(([categories, groups, entries, budgets]) => {
        if (!cancelled) setData({ categories, groups, entries, budgets })
      })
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

  const lastEntryBefore = useCallback(
    (categoryId: Id, month: Month) => repository.lastEntryBefore(categoryId, year, month),
    [year],
  )

  return { data, error, saveEntry, saveEntries, deleteEntry, restoreEntry, saveCategory, saveBudget, lastEntryBefore }
}
