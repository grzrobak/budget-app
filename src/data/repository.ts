import type { Grosze } from '../domain/money'
import type { Category, DistributiveOmit, Entry, Group, Id, Month, MonthBudget } from '../domain/types'

/** Nowa kategoria (bez id) albo zmiana istniejącej (z id). `updatedAt` ustawia repozytorium. */
export type CategoryInput = DistributiveOmit<Category, 'id' | 'updatedAt'> & { id?: Id }

/** Dane komórki (kategoria × miesiąc). Wpis jest identyfikowany przez (categoryId, year, month). */
export type EntryInput = Omit<Entry, 'id' | 'updatedAt'>

/** Nowa grupa (bez id) albo zmiana istniejącej (z id). */
export type GroupInput = Omit<Group, 'id' | 'updatedAt'> & { id?: Id }

/** Kategoria → dane do zapisu (bez `updatedAt`, które ustawia repozytorium). */
export const toCategoryInput = ({ updatedAt: _u, ...rest }: Category): CategoryInput => rest

export interface YearMonthKey {
  year: number
  month: Month
}

export interface MonthBudgetInput extends YearMonthKey {
  amount: Grosze
}

export interface MonthsDataCount {
  entries: number
  budgets: number
}

/** Pełna kopia danych (kopia zapasowa JSON). */
export interface BackupData {
  format: 'budget-app-backup'
  /** v2: grupy prezentacji (`groups`, `ExpenseCategory.groupId/accounting`). Kopie v1 są konwertowane przy wczytaniu. */
  version: 2
  /** ISO 8601 */
  exportedAt: string
  groups: Group[]
  categories: Category[]
  entries: Entry[]
  monthBudgets: MonthBudget[]
}

/**
 * Jedyny punkt dostępu UI do danych. UI nie woła Dexie bezpośrednio –
 * dzięki temu można podmienić/rozszerzyć implementację (np. o synchronizację z chmurą)
 * bez przepisywania ekranów.
 *
 * Każdy zapis nadaje rekordowi trwałe id (UUID) przy tworzeniu i aktualizuje `updatedAt`.
 */
export interface BudgetRepository {
  /** Wszystkie kategorie (także zarchiwizowane), posortowane po `order`. */
  listCategories(): Promise<Category[]>
  /** Tworzy kategorię (bez id) albo zastępuje istniejącą (z id). */
  saveCategory(input: CategoryInput): Promise<Category>
  /** Grupy prezentacji wydatków, posortowane po `order`. */
  listGroups(): Promise<Group[]>
  /** Tworzy grupę (bez id) albo zastępuje istniejącą (z id). */
  saveGroup(input: GroupInput): Promise<Group>
  /**
   * Usuwa grupę, przenosząc jej kategorie (także zarchiwizowane) do `moveToGroupId` – w jednej transakcji.
   * Zwraca liczbę przeniesionych kategorii.
   */
  deleteGroup(id: Id, moveToGroupId: Id): Promise<number>

  /** Wszystkie wpisy z danego roku. */
  listEntries(year: number): Promise<Entry[]>
  /** Tworzy albo aktualizuje wpis dla (categoryId, year, month); id istniejącego wpisu się nie zmienia. */
  upsertEntry(input: EntryInput): Promise<Entry>
  /** Jak `upsertEntry`, dla wielu wpisów w jednej transakcji (import). */
  upsertEntries(inputs: readonly EntryInput[]): Promise<Entry[]>
  /** Usuwa wpis (tylko komórkę miesiąca, nie kategorię). Brak wpisu o tym id nie jest błędem. */
  deleteEntry(id: Id): Promise<void>
  /** Przywraca usunięty wpis z tym samym id (np. „Cofnij”). */
  restoreEntry(entry: Entry): Promise<Entry>
  /** Ostatni wpis kategorii przed danym miesiącem (najbliższy wcześniejszy), także z poprzednich lat. */
  lastEntryBefore(categoryId: Id, year: number, month: Month): Promise<Entry | undefined>

  /** Budżety miesięczne z danego roku. */
  listMonthBudgets(year: number): Promise<MonthBudget[]>
  /** Ustawia kwotę „budżet” dla miesiąca; id istniejącego rekordu się nie zmienia. */
  setMonthBudget(year: number, month: Month, amount: Grosze): Promise<MonthBudget>

  /** Ile wpisów i budżetów jest zapisanych w podanych miesiącach. */
  countMonthsData(months: readonly YearMonthKey[]): Promise<MonthsDataCount>
  /**
   * W jednej transakcji: usuwa wszystkie wpisy i budżety z podanych miesięcy, potem zapisuje nowe.
   * Kategorii nie rusza. Nowe wpisy i budżety muszą należeć do podanych miesięcy.
   */
  replaceMonths(
    months: readonly YearMonthKey[],
    entries: readonly EntryInput[],
    budgets: readonly MonthBudgetInput[],
  ): Promise<{ deleted: MonthsDataCount; entries: Entry[]; budgets: MonthBudget[] }>

  /** Wszystkie dane do kopii zapasowej JSON. */
  exportAll(): Promise<BackupData>
  /**
   * Plan nowego roku w jednej transakcji: zmienione kategorie (np. kwoty domyślne), wpisy (upsert) i budżety.
   */
  createYearPlan(
    categories: readonly CategoryInput[],
    entries: readonly EntryInput[],
    budgets: readonly MonthBudgetInput[],
  ): Promise<void>
  /** Zastępuje WSZYSTKIE dane zawartością kopii (w jednej transakcji). Dane muszą być sprawdzone przez `parseBackup`. */
  importAll(data: BackupData): Promise<void>
}

export function assertMonth(month: Month): void {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Miesiąc musi być liczbą 1–12, otrzymano: ${month}`)
  }
}

export function assertAmount(amount: Grosze): void {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError(`Kwota musi być całkowitą liczbą groszy, otrzymano: ${amount}`)
  }
}
