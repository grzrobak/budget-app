import type { Category, Id } from '../../domain/types'
import { nameKey } from './cells'
import type { ImportPlan } from './plan'

export interface ArchiveCandidate {
  /** `${kind}:${nameKey}` – ten sam klucz co w planie importu. */
  key: string
  name: string
  kind: Category['kind']
  /** Istniejąca kategoria w bazie; `null` = powstanie z importu. */
  categoryId: Id | null
}

export interface ArchivePlan {
  /** Nieaktualne i jeszcze niezarchiwizowane (także nowe z importu i kategorie spoza pliku). */
  toArchive: ArchiveCandidate[]
  /** Aktualne, ale zarchiwizowane w bazie. */
  toRestore: ArchiveCandidate[]
}

export const categoryKeyOf = (c: Pick<Category, 'kind' | 'name'>) => `${c.kind}:${nameKey(c.name)}`

/**
 * Archiwizacja po imporcie. Kategoria jest aktualna, jeśli jest wierszem (choćby bez kwot) w arkuszu
 * najnowszego importowanego roku – takie mają `archived = false`, pozostałe `archived = true`.
 * Dotyczy wydatków, przychodów i sald, także kategorii w bazie, których w pliku nie ma.
 * Wyjątek: kategoria z wpisami w latach późniejszych niż najnowszy importowany (`usedAfterLatest`) jest nadal
 * używana – nie archiwizujemy jej (np. przy imporcie samego starego arkusza).
 */
export function archivePlan(
  plan: Pick<ImportPlan, 'categories' | 'latestYear'>,
  existing: readonly Category[],
  usedAfterLatest: ReadonlySet<Id>,
): ArchivePlan {
  const result: ArchivePlan = { toArchive: [], toRestore: [] }
  if (plan.latestYear === null) return result
  const byKey = new Map(existing.map((c) => [categoryKeyOf(c), c]))
  const inPlan = new Set<string>()

  for (const d of plan.categories) {
    inPlan.add(d.key)
    const match = byKey.get(d.key)
    const candidate = { key: d.key, name: match?.name ?? d.name, kind: d.kind, categoryId: match?.id ?? null }
    if (d.current) {
      if (match?.archived) result.toRestore.push(candidate)
    } else if (!match || (!match.archived && !usedAfterLatest.has(match.id))) {
      result.toArchive.push(candidate)
    }
  }

  for (const c of existing) {
    const key = categoryKeyOf(c)
    if (inPlan.has(key) || c.archived || usedAfterLatest.has(c.id)) continue
    result.toArchive.push({ key, name: c.name, kind: c.kind, categoryId: c.id })
  }
  return result
}
