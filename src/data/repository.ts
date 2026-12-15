import { DEFAULT_SAFETY_BUFFER, SETTINGS_ID, type Settings, type Timestamp } from '../domain/types'
import type { Grosze } from '../domain/money'
import type {
  Account,
  Category,
  DistributiveOmit,
  Entry,
  Goal,
  Group,
  Id,
  Month,
  MonthBudget,
  PlanRule,
  Snapshot,
  Withdrawal,
} from '../domain/types'

/**
 * Nowa kategoria (bez id) albo zmiana istniejącej (z id). `updatedAt` ustawia repozytorium.
 * `method` i `variable` są opcjonalne – brak = dotychczasowa wartość, a dla nowej kategorii
 * `manual` i `false` (stary model ich nie miał).
 */
export type CategoryInput = DistributiveOmit<Category, 'id' | 'updatedAt' | 'method' | 'variable' | 'deletedAt'> & {
  id?: Id
  method?: Category['method']
  variable?: boolean
}

/**
 * Dane komórki (kategoria × miesiąc). Wpis jest identyfikowany przez (categoryId, year, month).
 * `planned` opcjonalne: przy tworzeniu = `amount`, przy aktualizacji zachowuje dotychczasowy plan.
 */
export type EntryInput = Omit<Entry, 'id' | 'updatedAt' | 'deletedAt' | 'planned'> & { planned?: Grosze }

/** Nowa grupa (bez id) albo zmiana istniejącej (z id). */
export type GroupInput = Omit<Group, 'id' | 'updatedAt' | 'deletedAt'> & { id?: Id }

export type PlanRuleInput = Omit<PlanRule, 'id' | 'updatedAt' | 'deletedAt'> & { id?: Id }
export type AccountInput = Omit<Account, 'id' | 'updatedAt' | 'deletedAt'> & { id?: Id }
export type SnapshotInput = Omit<Snapshot, 'id' | 'updatedAt' | 'deletedAt'> & { id?: Id }
export type WithdrawalInput = Omit<Withdrawal, 'id' | 'updatedAt' | 'deletedAt'> & { id?: Id }
export type GoalInput = Omit<Goal, 'id' | 'updatedAt' | 'deletedAt'> & { id?: Id }
export type SettingsInput = Pick<Settings, 'safetyBuffer'>

/** Kategoria → dane do zapisu (bez `updatedAt` i `deletedAt`, które ustawia repozytorium). */
export const toCategoryInput = ({ updatedAt: _u, deletedAt: _d, ...rest }: Category): CategoryInput => rest

/**
 * Domyślny rekord ustawień. `updatedAt: 0` – użytkownik ich jeszcze nie zmieniał,
 * więc przy scalaniu każde ustawienie z innego urządzenia jest nowsze.
 */
export const defaultSettings = (): Settings => ({
  id: SETTINGS_ID,
  safetyBuffer: DEFAULT_SAFETY_BUFFER,
  updatedAt: 0,
  deletedAt: null,
})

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

/** Tabele synchronizowane między urządzeniami (nazwy jak tabele Dexie). */
export const SYNC_TABLES = [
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
] as const

export type SyncTable = (typeof SYNC_TABLES)[number]

/** Rekord w pliku synchronizacji – wspólne metadane i pola tabeli. */
export interface SyncRecord {
  id: Id
  updatedAt: Timestamp
  deletedAt?: Timestamp | null
  [field: string]: unknown
}

/** Pełny stan danych do synchronizacji (także nagrobki). */
export type SyncData = Record<SyncTable, SyncRecord[]>

/** Słuchacz zmian danych w repozytorium. */
export type ChangeListener = () => void

/** Puste dane synchronizacji (wszystkie tabele bez rekordów). */
export const emptySyncData = (): SyncData =>
  Object.fromEntries(SYNC_TABLES.map((table) => [table, []])) as unknown as SyncData

/**
 * Pełna kopia danych (kopia zapasowa JSON). Rekordy usunięte (nagrobki) nie trafiają do kopii.
 * v1/v2 to starsze kopie (migrowane przy wczytaniu), v3 to bieżący model.
 */
export interface BackupData {
  format: 'budget-app-backup'
  version: 3
  /** ISO 8601 */
  exportedAt: string
  groups: Group[]
  categories: Category[]
  entries: Entry[]
  monthBudgets: MonthBudget[]
  planRules: PlanRule[]
  accounts: Account[]
  snapshots: Snapshot[]
  withdrawals: Withdrawal[]
  goals: Goal[]
  settings: Settings
}

/**
 * Jedyny punkt dostępu UI do danych. UI nie woła Dexie bezpośrednio –
 * dzięki temu można podmienić/rozszerzyć implementację (np. o synchronizację z chmurą)
 * bez przepisywania ekranów.
 *
 * Każdy zapis nadaje rekordowi trwałe id (UUID) przy tworzeniu i aktualizuje `updatedAt`.
 * Usuwanie jest miękkie: rekord dostaje `deletedAt` (nagrobek), a listy go pomijają.
 */
export interface BudgetRepository {
  /** Wszystkie aktywne kategorie (także zarchiwizowane), posortowane po `order`. */
  listCategories(): Promise<Category[]>
  /** Tworzy kategorię (bez id) albo zastępuje istniejącą (z id). */
  saveCategory(input: CategoryInput): Promise<Category>
  /** Grupy prezentacji wydatków, posortowane po `order`. */
  listGroups(): Promise<Group[]>
  /** Tworzy grupę (bez id) albo zastępuje istniejącą (z id). */
  saveGroup(input: GroupInput): Promise<Group>
  /**
   * Usuwa grupę (miękko), przenosząc jej kategorie (także zarchiwizowane) do `moveToGroupId` – w jednej transakcji.
   * Zwraca liczbę przeniesionych kategorii.
   */
  deleteGroup(id: Id, moveToGroupId: Id): Promise<number>

  /** Wszystkie aktywne wpisy z danego roku. */
  listEntries(year: number): Promise<Entry[]>
  /** Tworzy albo aktualizuje wpis dla (categoryId, year, month); id istniejącego wpisu się nie zmienia. */
  upsertEntry(input: EntryInput): Promise<Entry>
  /** Jak `upsertEntry`, dla wielu wpisów w jednej transakcji (import). */
  upsertEntries(inputs: readonly EntryInput[]): Promise<Entry[]>
  /** Miękko usuwa wpis (tylko komórkę miesiąca, nie kategorię). Brak wpisu o tym id nie jest błędem. */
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
   * W jednej transakcji: usuwa (miękko) wszystkie wpisy i budżety z podanych miesięcy, potem zapisuje nowe.
   * Kategorii nie rusza. Nowe wpisy i budżety muszą należeć do podanych miesięcy.
   */
  replaceMonths(
    months: readonly YearMonthKey[],
    entries: readonly EntryInput[],
    budgets: readonly MonthBudgetInput[],
  ): Promise<{ deleted: MonthsDataCount; entries: Entry[]; budgets: MonthBudget[] }>

  /** Reguły planu (do generowania planu roku). */
  listPlanRules(): Promise<PlanRule[]>
  savePlanRule(input: PlanRuleInput): Promise<PlanRule>
  deletePlanRule(id: Id): Promise<void>

  /** Konta, których salda śledzimy. */
  listAccounts(): Promise<Account[]>
  saveAccount(input: AccountInput): Promise<Account>
  deleteAccount(id: Id): Promise<void>

  /** Stany kont z banku (Snapshot) z danego roku. */
  listSnapshots(year: number): Promise<Snapshot[]>
  /** Zapisuje stan konta na (accountId, year, month) – nadpisuje istniejący. */
  saveSnapshot(input: SnapshotInput): Promise<Snapshot>
  deleteSnapshot(id: Id): Promise<void>

  /** Wydatki z oszczędności z danego roku. */
  listWithdrawals(year: number): Promise<Withdrawal[]>
  saveWithdrawal(input: WithdrawalInput): Promise<Withdrawal>
  deleteWithdrawal(id: Id): Promise<void>

  /** Cele roczne. */
  listGoals(year: number): Promise<Goal[]>
  saveGoal(input: GoalInput): Promise<Goal>
  deleteGoal(id: Id): Promise<void>

  /** Ustawienia (bezpieczny zapas); domyślne, gdy baza jeszcze ich nie ma. */
  getSettings(): Promise<Settings>
  saveSettings(input: SettingsInput): Promise<Settings>

  /** Wszystkie rekordy (także usunięte/nagrobki) do scalenia i wysłania. */
  exportSyncData(): Promise<SyncData>
  /**
   * Zapisuje scalone rekordy (po id). `replace` czyści lokalne tabele przed wstawieniem –
   * tylko pierwsza synchronizacja na urządzeniu bez danych użytkownika.
   * `purgeTombstonesBefore` usuwa fizycznie stare nagrobki (czyszczenie po 90 dniach z SPEC).
   */
  importSyncData(
    data: SyncData,
    options?: { replace?: boolean; purgeTombstonesBefore?: Timestamp },
  ): Promise<void>
  /** Subskrypcja zmian danych (zapis przez repozytorium). Zwraca funkcję odpisującą. */
  subscribe(listener: ChangeListener): () => void

  /** Wszystkie dane do kopii zapasowej JSON. */
  exportAll(): Promise<BackupData>
  /**
   * Plan nowego roku w jednej transakcji: zmienione kategorie (np. kwoty domyślne), wpisy (upsert) i budżety.
   * Opcjonalnie reguły planu, cele i ustawienia (zapis razem z planem).
   */
  createYearPlan(
    categories: readonly CategoryInput[],
    entries: readonly EntryInput[],
    budgets: readonly MonthBudgetInput[],
    extras?: {
      planRules?: readonly PlanRuleInput[]
      goals?: readonly GoalInput[]
      settings?: SettingsInput
    },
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
