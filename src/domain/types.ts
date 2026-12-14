import type { Grosze } from './money'

/** Trwały identyfikator rekordu (UUID) – stały przez całe życie rekordu, także po synchronizacji. */
export type Id = string

/** Czas ostatniej zmiany rekordu w milisekundach od epoki (Date.now()). */
export type Timestamp = number

/** Miesiąc 1–12. */
export type Month = number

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
export interface Group {
  id: Id
  name: string
  order: number
  /** Kolor jako #rrggbb. */
  color: string
  updatedAt: Timestamp
}

/** Sposób zapłaty: „zlecenie” (zlecenie stałe) albo „x” (ręcznie). */
export type PaymentMethod = 'standing_order' | 'manual'

interface CategoryBase {
  id: Id
  name: string
  /** Domyślna, planowana kwota pozycji (kolumna B arkusza). */
  defaultAmount: Grosze
  /** Kolejność wiersza w arkuszu. */
  order: number
  archived: boolean
  updatedAt: Timestamp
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

/** Komórka arkusza: kwota i status/notatka pozycji w danym miesiącu. Unikalna po (categoryId, year, month). */
export interface Entry {
  id: Id
  categoryId: Id
  year: number
  month: Month
  /** Kwota w groszach; ujemna oznacza zwrot. */
  amount: Grosze
  paid: boolean
  method: PaymentMethod | null
  note: string
  /**
   * Tylko dla przychodów: czy ten wpis wlicza się do bilansu.
   * `null`/brak = jak w kategorii (`IncomeCategory.includeInBalance`).
   */
  includeInBalance?: boolean | null
  updatedAt: Timestamp
}

/** Czy wpis przychodu wlicza się do bilansu: wartość z wpisu, a gdy jej nie ma – z kategorii. */
export function incomeIncluded(entry: Pick<Entry, 'includeInBalance'>, category: IncomeCategory): boolean {
  return entry.includeInBalance ?? category.includeInBalance
}

/** Kwota „budżet” na bieżące życie w danym miesiącu. Unikalna po (year, month). */
export interface MonthBudget {
  id: Id
  year: number
  month: Month
  amount: Grosze
  updatedAt: Timestamp
}

/** Omit rozdzielny po unii – zachowuje rozróżnienie po `kind`. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
