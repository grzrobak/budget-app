import type { Grosze } from './money'

/** Trwały identyfikator rekordu (UUID) – stały przez całe życie rekordu, także po synchronizacji. */
export type Id = string

/** Czas ostatniej zmiany rekordu w milisekundach od epoki (Date.now()). */
export type Timestamp = number

/** Miesiąc 1–12. */
export type Month = number

/** Rok i miesiąc, np. początek reguły planu. */
export interface YearMonth {
  year: number
  month: Month
}

/**
 * Metadane wspólne dla wszystkich rekordów – przygotowanie pod synchronizację.
 * `deletedAt` to „nagrobek”: repozytorium nie usuwa rekordów fizycznie, tylko je oznacza,
 * a zapytania pomijają oznaczone. Brak pola = rekord aktywny.
 */
export interface SyncMeta {
  id: Id
  updatedAt: Timestamp
  deletedAt?: Timestamp | null
}

export type CategoryKind = 'expense' | 'income' | 'tracker'

/**
 * Rozliczenie wydatku – steruje WYŁĄCZNIE obliczeniami:
 * - regular – zwykłe (domowe),
 * - savings – oszczędności: liczą się do Kosztów, ale nie do „Kosztów bez oszczędzania”,
 * - business – działalność: koszty firmy, pomniejszają Dochód.
 * Niezależne od grupy prezentacji (`ExpenseCategory.groupId`).
 */
export type Accounting = 'regular' | 'savings' | 'business'

/** Edytowalna grupa prezentacji wydatków (np. „Dom i media”, „Dzieci”). Nie wpływa na obliczenia. */
export interface Group extends SyncMeta {
  name: string
  order: number
  /** Kolor jako #rrggbb. */
  color: string
}

/** Sposób zapłaty: „zlecenie” (zlecenie stałe) albo „x” (ręcznie). */
export type PaymentMethod = 'standing_order' | 'manual'

interface CategoryBase extends SyncMeta {
  name: string
  /** Domyślna, planowana kwota pozycji (kolumna B arkusza). */
  defaultAmount: Grosze
  /** Kolejność wiersza w arkuszu. */
  order: number
  archived: boolean
  /** Planowany sposób zapłaty pozycji (wpis może go nadpisać). */
  method: PaymentMethod
  /** Kwota zmienna – w planie to tylko szacunek. */
  variable: boolean
}

export interface ExpenseCategory extends CategoryBase {
  kind: 'expense'
  /** Rozliczenie (obliczenia). */
  accounting: Accounting
  /** Grupa prezentacji (`Group.id`). Przychody i salda mają stałe sekcje. */
  groupId: Id
}

export interface IncomeCategory extends CategoryBase {
  kind: 'income'
  /** Czy przychód wlicza się do bilansu (Dochód, Zostaje, Nadwyżka). */
  includeInBalance: boolean
}

/** Wiersz informacyjny (hipoteka, oszczędności, PPK…) – nie wpływa na podsumowania. */
export interface TrackerCategory extends CategoryBase {
  kind: 'tracker'
}

export type Category = ExpenseCategory | IncomeCategory | TrackerCategory

/**
 * Komórka arkusza: kwota i status/notatka pozycji w danym miesiącu. Unikalna po (categoryId, year, month).
 * `planned` (plan) i `amount` (rzeczywistość) są osobno, żeby dało się je porównać.
 */
export interface Entry extends SyncMeta {
  categoryId: Id
  year: number
  month: Month
  /** Kwota z planu – ustalana przy planowaniu roku i niezmieniana w trakcie roku. */
  planned: Grosze
  /** Kwota bieżąca/rzeczywista w groszach; ujemna oznacza zwrot. */
  amount: Grosze
  paid: boolean
  method: PaymentMethod | null
  note: string
  /**
   * Tylko dla przychodów: czy ten wpis wlicza się do bilansu.
   * `null`/brak = jak w kategorii (`IncomeCategory.includeInBalance`).
   */
  includeInBalance?: boolean | null
}

/** Czy wpis przychodu wlicza się do bilansu: wartość z wpisu, a gdy jej nie ma – z kategorii. */
export function incomeIncluded(entry: Pick<Entry, 'includeInBalance'>, category: IncomeCategory): boolean {
  return entry.includeInBalance ?? category.includeInBalance
}

/** Kwota „budżet” na bieżące życie w danym miesiącu. Unikalna po (year, month). */
export interface MonthBudget extends SyncMeta {
  year: number
  month: Month
  amount: Grosze
}

/** Częstotliwość reguły planu pozycji. */
export type PlanFrequency = 'monthly' | 'months' | 'once'

/**
 * Reguła powtarzania pozycji – z niej generuje się plan roku (`planFromRules`).
 * `from`/`to` włącznie; `to: null` = bez końca.
 */
export interface PlanRule extends SyncMeta {
  categoryId: Id
  amount: Grosze
  frequency: PlanFrequency
  /** Miesiące 1–12 dla `frequency = 'months'`; puste dla pozostałych. */
  months: Month[]
  from: YearMonth
  to: YearMonth | null
}

export type AccountType = 'loan' | 'savings' | 'other'

/** Przepływ kategorii na saldo konta: wpis × `factor` (np. nadpłata kredytu ×(−1)). */
export interface AccountFlow {
  categoryId: Id
  factor: number
}

/** Konto, którego saldo śledzimy (kredyt, oszczędności, inne). */
export interface Account extends SyncMeta {
  name: string
  type: AccountType
  flows: AccountFlow[]
  /** Stała zmiana salda co miesiąc, np. −kapitał raty kredytu. */
  monthlyDelta: Grosze
}

/** Rzeczywisty stan konta z banku wpisany ręcznie; nadpisuje prognozę. Unikalny po (accountId, year, month). */
export interface Snapshot extends SyncMeta {
  accountId: Id
  year: number
  month: Month
  value: Grosze
}

/** Wydatek z oszczędności (duży: wyjazd, meble, remont). Zmniejsza saldo konta, nie wpływa na „Zostaje”. */
export interface Withdrawal extends SyncMeta {
  accountId: Id
  year: number
  month: Month
  amount: Grosze
  note: string
}

export type GoalType = 'contributions' | 'balance'

/** Cel roczny: suma wpisów pozycji (`contributions`) albo saldo konta na 31.12 (`balance`). */
export interface Goal extends SyncMeta {
  year: number
  type: GoalType
  /** Pozycja dla `contributions`; `null` dla celu salda. */
  categoryId: Id | null
  /** Konto dla `balance`; `null` dla celu wpłat. */
  accountId: Id | null
  target: Grosze
}

/** Ustawienia aplikacji (jeden rekord o stałym `SETTINGS_ID`). */
export interface Settings extends SyncMeta {
  /** Bezpieczny zapas miesięcznej nadwyżki. */
  safetyBuffer: Grosze
}

/** Domyślny bezpieczny zapas: 2 500 zł. */
export const DEFAULT_SAFETY_BUFFER: Grosze = 2500_00

/** Stałe id rekordu ustawień – takie samo na każdym urządzeniu, żeby scalanie nie tworzyło duplikatów. */
export const SETTINGS_ID = '00000000-0000-4000-8000-000000000001'

/** Omit rozdzielny po unii – zachowuje rozróżnienie po `kind`. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
