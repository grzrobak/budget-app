import { toCategoryInput, type BudgetRepository, type CategoryInput, type MonthsDataCount } from '../../data/repository'
import { categoryKeyOf } from './archive'
import { resolveGroupId } from '../../domain/groups'
import type { Category, Group, Id } from '../../domain/types'
import { nameKey } from './cells'
import { monthKey, type CategoryDraft, type ImportPlan } from './plan'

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
  /** Konta utworzone / zaktualizowane z wierszy informacyjnych. */
  accountsCreated: number
  accountsUpdated: number
  /** Zapisane stany kont (Snapshot). */
  snapshots: number
  /** Zapisane wypłaty z oszczędności (Withdrawal). */
  withdrawals: number
  /** Kategorie zarchiwizowane / przywrócone po imporcie (patrz `archivePlan`). */
  archived: number
  restored: number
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
/** Klucze (`rodzaj:nazwa`) kategorii do zarchiwizowania i przywrócenia – wybrane w podglądzie. */
export interface ArchiveSelection {
  archive: readonly string[]
  restore: readonly string[]
}

export async function applyImport(
  plan: ImportPlan,
  repo: BudgetRepository,
  mode: ImportMode,
  archive: ArchiveSelection = { archive: [], restore: [] },
): Promise<ImportResult> {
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

  // Konta z wierszy informacyjnych: stan wpisany ręcznie → Snapshot, a przepływy i stała zmiana ustawione w podglądzie.
  const existingAccounts = await repo.listAccounts()
  const accountsByKey = new Map(existingAccounts.map((a) => [`account:${nameKey(a.name)}`, a]))
  const accountIds = new Map<string, Id>()
  let accountsCreated = 0
  let accountsUpdated = 0
  for (const draft of plan.accounts) {
    const match = accountsByKey.get(draft.key)
    const flows = draft.flows.map((f) => {
      // Pozycja może być tylko w aplikacji (dodana po imporcie), a nie w arkuszu.
      const categoryId = ids.get(f.categoryKey) ?? existing.get(f.categoryKey)?.id
      if (!categoryId) throw new Error(`Nieznana kategoria przepływu: ${f.categoryKey}`)
      return { categoryId, factor: f.factor }
    })
    const saved = await repo.saveAccount({
      id: match?.id,
      name: draft.name,
      type: draft.type,
      flows,
      monthlyDelta: draft.monthlyDelta,
    })
    accountIds.set(draft.key, saved.id)
    if (match) accountsUpdated++
    else accountsCreated++
  }

  let snapshots = 0
  if (plan.accounts.length > 0) {
    if (mode === 'replace') {
      // Stany kont z importowanych miesięcy są zastępowane danymi z arkusza (ponowny import nie zostawia starych).
      const imported = new Set(plan.months.map(monthKey))
      const wanted = new Set(accountIds.values())
      for (const year of new Set(plan.months.map((m) => m.year))) {
        for (const snapshot of await repo.listSnapshots(year)) {
          if (wanted.has(snapshot.accountId) && imported.has(monthKey(snapshot))) {
            await repo.deleteSnapshot(snapshot.id)
          }
        }
      }
    }
    for (const draft of plan.accounts) {
      const accountId = accountIds.get(draft.key)!
      for (const point of draft.snapshots) {
        await repo.saveSnapshot({ accountId, year: point.year, month: point.month, value: point.value })
        snapshots++
      }
    }
  }

  let withdrawals = 0
  if (plan.withdrawals.length > 0) {
    const accountId = plan.withdrawalAccountKey ? accountIds.get(plan.withdrawalAccountKey) : undefined
    if (!accountId) throw new Error('Wybierz konto oszczędności dla wypłat z oszczędności.')
    if (mode === 'replace') {
      const imported = new Set(plan.months.map(monthKey))
      for (const year of new Set(plan.months.map((m) => m.year))) {
        for (const withdrawal of await repo.listWithdrawals(year)) {
          if (withdrawal.accountId === accountId && imported.has(monthKey(withdrawal))) {
            await repo.deleteWithdrawal(withdrawal.id)
          }
        }
      }
    }
    const existingWithdrawals =
      mode === 'append'
        ? (await Promise.all([...new Set(plan.withdrawals.map((w) => w.year))].map((y) => repo.listWithdrawals(y)))).flat()
        : []
    for (const w of plan.withdrawals) {
      const duplicate = existingWithdrawals.some(
        (x) =>
          x.accountId === accountId &&
          x.year === w.year &&
          x.month === w.month &&
          x.amount === w.amount &&
          x.note === w.note,
      )
      if (duplicate) continue
      await repo.saveWithdrawal({ accountId, year: w.year, month: w.month, amount: w.amount, note: w.note })
      withdrawals++
    }
  }

  // Archiwizacja: osobny krok, bo dotyczy też istniejących kategorii (także w trybie „zastąp”) i spoza pliku.
  let archived = 0
  let restored = 0
  const wanted = new Map<string, boolean>([
    ...archive.archive.map((k) => [k, true] as const),
    ...archive.restore.map((k) => [k, false] as const),
  ])
  if (wanted.size > 0) {
    for (const c of await repo.listCategories()) {
      const flag = wanted.get(categoryKeyOf(c))
      if (flag === undefined || c.archived === flag) continue
      await repo.saveCategory(toCategoryInput({ ...c, archived: flag }))
      if (flag) archived++
      else restored++
    }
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
    accountsCreated,
    accountsUpdated,
    snapshots,
    withdrawals,
    archived,
    restored,
    years,
  }
}
