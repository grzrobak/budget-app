import type { BudgetRepository, CategoryInput, MonthsDataCount } from '../../data/repository'
import { resolveGroupId } from '../../domain/groups'
import type { Category, Group, Id } from '../../domain/types'
import { nameKey } from './cells'
import type { CategoryDraft, ImportPlan } from './plan'

/**
 * - `replace` – „Zastąp dane z importowanych miesięcy”: w jednej transakcji usuwa wpisy i budżety ze wszystkich
 *   miesięcy wybranych arkuszy, potem zapisuje import. Istniejących kategorii nie zmienia.
 * - `append` – „Dodaj do istniejących”: upsert wpisów i budżetów; dopasowane kategorie dostają ustawienia z podglądu.
 */
export type ImportMode = 'replace' | 'append'

export interface ImportResult {
  mode: ImportMode
  categoriesCreated: number
  /** `append`: kategorie nadpisane ustawieniami z podglądu. */
  categoriesUpdated: number
  /** `replace`: istniejące kategorie użyte bez zmian. */
  categoriesKept: number
  entries: number
  budgets: number
  /** `replace`: ile usunięto przed zapisem. */
  deleted: MonthsDataCount | null
  years: number[]
}

const existingKey = (c: Category) => `${c.kind}:${nameKey(c.name)}`

/**
 * Grupa wydatku z podglądu: wybrana ręcznie, a bez wyboru – obecna grupa istniejącej kategorii
 * (nie przenosimy jej po cichu), a dla nowej – wg mapowania nazw (brak takiej grupy → „Inne”).
 */
export function draftGroupId(draft: CategoryDraft, groups: readonly Group[], existing?: Category): Id | undefined {
  const known = (id: Id | null | undefined) => (id && groups.some((g) => g.id === id) ? id : undefined)
  return (
    known(draft.groupId) ??
    known(existing?.kind === 'expense' ? existing.groupId : undefined) ??
    resolveGroupId(draft.groupName ?? '', groups)
  )
}

function toInput(draft: CategoryDraft, existing: Category | undefined, groups: readonly Group[]): CategoryInput {
  const base = {
    id: existing?.id,
    name: draft.name,
    defaultAmount: draft.defaultAmount,
    order: existing?.order ?? draft.order,
    archived: existing?.archived ?? false,
  }
  switch (draft.kind) {
    case 'expense': {
      const groupId = draftGroupId(draft, groups, existing)
      if (!groupId) throw new Error('Brak grup wydatków – dodaj grupę w ekranie Kategorie.')
      return { ...base, kind: 'expense', accounting: draft.accounting ?? 'regular', groupId }
    }
    case 'income':
      return { ...base, kind: 'income', includeInBalance: draft.includeInBalance ?? true }
    case 'tracker':
      return { ...base, kind: 'tracker' }
  }
}

/**
 * Zapisuje plan importu. Kategorie łączone są z istniejącymi po (rodzaj, nazwa).
 * Nowe kategorie powstają z ustawieniami z podglądu. Dalej zależnie od trybu – patrz `ImportMode`.
 */
export async function applyImport(plan: ImportPlan, repo: BudgetRepository, mode: ImportMode): Promise<ImportResult> {
  const existing = new Map((await repo.listCategories()).map((c) => [existingKey(c), c]))
  const groups = await repo.listGroups()
  const ids = new Map<string, Id>()
  let created = 0
  let updated = 0
  let kept = 0

  for (const draft of plan.categories) {
    const match = existing.get(draft.key)
    if (match && mode === 'replace') {
      ids.set(draft.key, match.id)
      kept++
      continue
    }
    const saved = await repo.saveCategory(toInput(draft, match, groups))
    ids.set(draft.key, saved.id)
    if (match) updated++
    else created++
  }

  const entries = plan.entries.map(({ categoryKey, ...e }) => ({ ...e, categoryId: ids.get(categoryKey)! }))
  let deleted: MonthsDataCount | null = null
  if (mode === 'replace') {
    deleted = (await repo.replaceMonths(plan.months, entries, plan.budgets)).deleted
  } else {
    await repo.upsertEntries(entries)
    for (const b of plan.budgets) await repo.setMonthBudget(b.year, b.month, b.amount)
  }

  const years = [...new Set(plan.months.map((m) => m.year))].sort((a, b) => a - b)
  return {
    mode,
    categoriesCreated: created,
    categoriesUpdated: updated,
    categoriesKept: kept,
    entries: plan.entries.length,
    budgets: plan.budgets.length,
    deleted,
    years,
  }
}
