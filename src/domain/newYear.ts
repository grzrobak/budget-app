import type { Grosze } from './money'
import type { Category, Entry, Id, Month, MonthBudget, PaymentMethod } from './types'

/** Pozycja podglądu „Nowy rok”. */
export interface NewYearRow {
  category: Category
  /** Czy utworzyć wpisy tej kategorii. */
  include: boolean
  /** Kwota na każdy miesiąc (zmiana tutaj = nowa kwota domyślna kategorii). */
  amount: Grosze
  /** Sposób płatności z ostatniego wpisu kategorii (np. zlecenie stałe), dziedziczony przez nowe wpisy. */
  method: PaymentMethod | null
}

export interface NewYearEntry {
  categoryId: Id
  year: number
  month: Month
  amount: Grosze
  paid: false
  method: PaymentMethod | null
  note: ''
  includeInBalance: null
}

export interface NewYearPlan {
  entries: NewYearEntry[]
  budgets: { year: number; month: Month; amount: Grosze }[]
  /** Komórki pominięte, bo w docelowym roku już jest wpis (niczego nie nadpisujemy). */
  skippedCells: number
  /** Miesiące pominięte, bo budżet już jest ustawiony. */
  skippedBudgets: number
}

/**
 * Wiersze podglądu: niezarchiwizowane kategorie w kolejności arkusza.
 * Domyślnie zaznaczone są przychody i wydatki; salda (trackery) nie – ich wartości nie powtarzają się co miesiąc.
 */
export function newYearRows(
  categories: readonly Category[],
  methods: ReadonlyMap<Id, PaymentMethod | null> = new Map(),
): NewYearRow[] {
  return categories
    .filter((c) => !c.archived)
    .sort((a, b) => a.order - b.order)
    .map((category) => ({
      category,
      include: category.kind !== 'tracker',
      amount: category.defaultAmount,
      method: category.kind === 'tracker' ? null : (methods.get(category.id) ?? null),
    }))
}

/**
 * Plan na rok `year`: każda zaznaczona kategoria dostaje swoją kwotę w każdym miesiącu jako niezapłacona,
 * budżet miesięczny = budżet z grudnia poprzedniego roku. Istniejących wpisów i budżetów nie nadpisujemy.
 */
export function planNewYear(
  year: number,
  rows: readonly NewYearRow[],
  decemberBudget: Grosze | null,
  existingEntries: readonly Pick<Entry, 'categoryId' | 'year' | 'month'>[],
  existingBudgets: readonly Pick<MonthBudget, 'year' | 'month'>[],
): NewYearPlan {
  const taken = new Set(existingEntries.filter((e) => e.year === year).map((e) => `${e.categoryId}|${e.month}`))
  const budgetTaken = new Set(existingBudgets.filter((b) => b.year === year).map((b) => b.month))
  const entries: NewYearEntry[] = []
  let skippedCells = 0

  for (const row of rows) {
    if (!row.include) continue
    for (let month = 1; month <= 12; month++) {
      if (taken.has(`${row.category.id}|${month}`)) {
        skippedCells++
        continue
      }
      entries.push({
        categoryId: row.category.id,
        year,
        month,
        amount: row.amount,
        paid: false,
        method: row.method,
        note: '',
        includeInBalance: null,
      })
    }
  }

  const budgets: NewYearPlan['budgets'] = []
  let skippedBudgets = 0
  if (decemberBudget !== null) {
    for (let month = 1; month <= 12; month++) {
      if (budgetTaken.has(month)) skippedBudgets++
      else budgets.push({ year, month, amount: decemberBudget })
    }
  }

  return { entries, budgets, skippedCells, skippedBudgets }
}

/** Kategorie, którym podgląd zmienił kwotę domyślną (do zapisania razem z planem). */
export function changedDefaults(rows: readonly NewYearRow[]): { category: Category; amount: Grosze }[] {
  return rows.filter((r) => r.include && r.amount !== r.category.defaultAmount).map((r) => ({ category: r.category, amount: r.amount }))
}
