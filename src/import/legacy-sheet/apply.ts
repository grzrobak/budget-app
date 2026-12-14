import type { BudgetRepository, CategoryInput } from '../../data/repository'
import type { Category, Id } from '../../domain/types'
import { nameKey } from './cells'
import type { CategoryDraft, ImportPlan } from './plan'

export interface ImportResult {
  categoriesCreated: number
  categoriesUpdated: number
  entries: number
  budgets: number
  years: number[]
}

const existingKey = (c: Category) => `${c.kind}:${nameKey(c.name)}`

function toInput(draft: CategoryDraft, existing: Category | undefined): CategoryInput {
  const base = {
    id: existing?.id,
    name: draft.name,
    defaultAmount: draft.defaultAmount,
    order: existing?.order ?? draft.order,
    archived: existing?.archived ?? false,
  }
  switch (draft.kind) {
    case 'expense':
      return { ...base, kind: 'expense', group: draft.group ?? 'regular' }
    case 'income':
      return { ...base, kind: 'income', includeInBalance: draft.includeInBalance ?? true }
    case 'tracker':
      return { ...base, kind: 'tracker' }
  }
}

/**
 * Zapisuje plan importu. Kategorie łączone są z istniejącymi po (rodzaj, nazwa);
 * wpisy i budżety są nadpisywane (upsert), więc ponowny import tego samego pliku niczego nie dubluje.
 */
export async function applyImport(plan: ImportPlan, repo: BudgetRepository): Promise<ImportResult> {
  const existing = new Map((await repo.listCategories()).map((c) => [existingKey(c), c]))
  const ids = new Map<string, Id>()
  let created = 0
  let updated = 0

  for (const draft of plan.categories) {
    const match = existing.get(draft.key)
    const saved = await repo.saveCategory(toInput(draft, match))
    ids.set(draft.key, saved.id)
    if (match) updated++
    else created++
  }

  await repo.upsertEntries(
    plan.entries.map(({ categoryKey, ...e }) => ({ ...e, categoryId: ids.get(categoryKey)! })),
  )
  for (const b of plan.budgets) await repo.setMonthBudget(b.year, b.month, b.amount)

  const years = [...new Set([...plan.entries, ...plan.budgets].map((x) => x.year))].sort((a, b) => a - b)
  return {
    categoriesCreated: created,
    categoriesUpdated: updated,
    entries: plan.entries.length,
    budgets: plan.budgets.length,
    years,
  }
}
