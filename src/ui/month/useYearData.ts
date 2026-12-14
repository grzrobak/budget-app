import { useCallback, useEffect, useState } from 'react'
import { repository, type CategoryInput, type EntryInput } from '../../data'
import type { Category, Entry, MonthBudget } from '../../domain/types'

export interface YearData {
  categories: Category[]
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

  useEffect(() => {
    let cancelled = false
    setData(null)
    Promise.all([repository.listCategories(), repository.listEntries(year), repository.listMonthBudgets(year)])
      .then(([categories, entries, budgets]) => {
        if (!cancelled) setData({ categories, entries, budgets })
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(String(e))
      })
    return () => {
      cancelled = true
    }
  }, [year])

  const saveEntry = useCallback(async (input: EntryInput) => {
    try {
      const saved = await repository.upsertEntry(input)
      setData((d) => d && { ...d, entries: replaceById(d.entries, saved) })
      return saved
    } catch (e) {
      setError(String(e))
      throw e
    }
  }, [])

  const saveCategory = useCallback(async (input: CategoryInput) => {
    try {
      const saved = await repository.saveCategory(input)
      setData((d) => d && { ...d, categories: replaceById(d.categories, saved) })
      return saved
    } catch (e) {
      setError(String(e))
      throw e
    }
  }, [])

  return { data, error, saveEntry, saveCategory }
}
