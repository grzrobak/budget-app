import type { Grosze } from './money'
import type {
  Account,
  Accounting,
  Category,
  Entry,
  Goal,
  GoalType,
  Id,
  Month,
  PaymentMethod,
  PlanFrequency,
  PlanRule,
  YearMonth,
} from './types'
import { monthOrdinal } from './yearMonth'

// ---------------------------------------------------------------------------
// Wykrywanie przypadków wymagających decyzji przy planowaniu nowego roku
// ---------------------------------------------------------------------------

export type PlanDecisionKind = 'finished' | 'empty' | 'no-end' | 'seasonal' | 'amount-changed'

export interface PlanDecision {
  /** `${kind}:${categoryId}` */
  key: string
  kind: PlanDecisionKind
  category: Category
  /** Czy domyślnie przenieść pozycję do nowego roku. */
  include: boolean
  /** Proponowana kwota miesięczna (dla przenoszonych). */
  amount: Grosze
  /** `null` = co miesiąc; lista = tylko te miesiące (sezonowe). */
  months: Month[] | null
  /** Ostatni miesiąc raty (dla „rata bez daty końca"); `null` = bez ograniczenia. */
  until: Month | null
  /** Krótki opis, dlaczego pozycja trafiła do decyzji. */
  reason: string
}

export interface DecisionContext {
  targetYear: number
  today: YearMonth
  categories: readonly Category[]
  /** Wpisy roku źródłowego. */
  entries: readonly Entry[]
  /** Wpisy roku poprzedniego (sezonowość). */
  previousEntries: readonly Entry[]
  planRules: readonly PlanRule[]
}

const MONTHS: Month[] = Array.from({ length: 12 }, (_, i) => i + 1)

const INSTALLMENT_WORDS = ['rata', 'raty', 'kredyt', 'leasing', 'pożyczka', 'hipoteka']

const looksLikeInstallment = (name: string): boolean => {
  const key = name.toLocaleLowerCase('pl')
  return INSTALLMENT_WORDS.some((word) => key.includes(word))
}

const median = (values: readonly number[]): number => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2)
}

const monthLabelList = (months: readonly Month[]): string =>
  [...months]
    .sort((a, b) => a - b)
    .map((m) => String(m).padStart(2, '0'))
    .join(', ')

/**
 * Wykrywa pozycje wymagające decyzji przed nowym rokiem:
 * - zakończone wpłaty (koniec reguły, kwota 0 albo brak wpisu na końcu roku) – domyślnie pomijane,
 * - pozycje bez wpisów w roku – domyślnie pomijane,
 * - raty bez daty końca – ustaw ostatnią ratę,
 * - wydatki powtarzające się w tych samych miesiącach – zaplanuj w tych miesiącach,
 * - zmiana kwoty w ostatnich miesiącach – wybierz nową kwotę (bez pozycji o zmiennej kwocie).
 * Jedna decyzja na pozycję (pierwszy pasujący przypadek).
 */
export function detectDecisions(context: DecisionContext): PlanDecision[] {
  const { targetYear, today, categories, entries, previousEntries, planRules } = context
  const end = monthOrdinal(today)
  /** Ostatni miesiąc roku źródłowego, który już trwa albo minął (0 = rok jeszcze się nie zaczął). */
  const sourceYear = targetYear - 1
  const lastMonth = today.year > sourceYear ? 12 : today.year === sourceYear ? today.month : 0
  const byCategory = new Map<Id, Entry[]>()
  for (const e of entries) byCategory.set(e.categoryId, [...(byCategory.get(e.categoryId) ?? []), e])
  const previousMonths = new Map<Id, Set<Month>>()
  for (const e of previousEntries) {
    if (e.amount === 0) continue
    const set = previousMonths.get(e.categoryId) ?? new Set<Month>()
    set.add(e.month)
    previousMonths.set(e.categoryId, set)
  }
  const rulesByCategory = new Map<Id, PlanRule[]>()
  for (const rule of planRules) {
    if (rule.deletedAt) continue
    rulesByCategory.set(rule.categoryId, [...(rulesByCategory.get(rule.categoryId) ?? []), rule])
  }

  const decisions: PlanDecision[] = []
  for (const category of categories) {
    if (category.archived || category.kind === 'tracker') continue
    const all = (byCategory.get(category.id) ?? []).sort((a, b) => monthOrdinal(a) - monthOrdinal(b))
    const past = all.filter((e) => monthOrdinal(e) <= end)
    const nonZero = past.filter((e) => e.amount !== 0)
    const latestAmount = nonZero.at(-1)?.amount ?? category.defaultAmount
    const rules = rulesByCategory.get(category.id) ?? []
    const endedRule = rules.find((rule) => rule.to !== null && rule.to.year < targetYear)
    const base = {
      key: '',
      category,
      amount: latestAmount,
      months: null,
      until: null,
    }

    const monthsUsed = [...new Set(nonZero.map((e) => e.month))].sort((a, b) => a - b)
    const previous = previousMonths.get(category.id) ?? new Set<Month>()

    if (all.length === 0) {
      decisions.push({
        ...base,
        key: `empty:${category.id}`,
        kind: 'empty',
        include: false,
        reason: 'brak wpisów w tym roku',
      })
      continue
    }

    // Kwota 0 albo brak wpisu na końcu roku oznacza koniec wpłat – chyba że w poprzednim roku w tych
    // miesiącach też nic nie było (wydatek sezonowy, np. raz w roku).
    const lastUsed = monthsUsed.at(-1) ?? 0
    const gap = MONTHS.filter((m) => m > lastUsed && m <= lastMonth)
    const plannedLater = all.some((e) => e.month > lastMonth && e.amount !== 0)
    const paymentsEnded =
      gap.length > 0 && !plannedLater && (previous.size === 0 || gap.some((m) => previous.has(m)))
    if (endedRule || paymentsEnded) {
      decisions.push({
        ...base,
        key: `finished:${category.id}`,
        kind: 'finished',
        include: false,
        reason: endedRule
          ? `ostatnia rata ${String(endedRule.to!.month).padStart(2, '0')}.${endedRule.to!.year}`
          : lastUsed === 0
            ? 'bez wpłat w tym roku'
            : `ostatnia wpłata ${String(lastUsed).padStart(2, '0')}.${targetYear - 1}`,
      })
      continue
    }

    const openRule = rules.find((rule) => rule.frequency === 'monthly' && rule.to === null)
    if (openRule && looksLikeInstallment(category.name)) {
      decisions.push({
        ...base,
        key: `no-end:${category.id}`,
        kind: 'no-end',
        include: true,
        until: 12,
        reason: 'rata bez daty końca – ustaw ostatnią ratę',
      })
      continue
    }

    const overlap = monthsUsed.filter((m) => previous.has(m)).length
    if (monthsUsed.length > 0 && monthsUsed.length < 12 && previous.size > 0 && overlap >= Math.min(2, monthsUsed.length)) {
      decisions.push({
        ...base,
        key: `seasonal:${category.id}`,
        kind: 'seasonal',
        include: true,
        amount: median(nonZero.map((e) => e.amount)) || latestAmount,
        months: monthsUsed,
        reason: `powtarza się w miesiącach ${monthLabelList(monthsUsed)} (także w poprzednim roku)`,
      })
      continue
    }

    const earlier = nonZero.slice(0, -1).map((e) => e.amount)
    if (earlier.length >= 2 && !category.variable) {
      const usual = median(earlier)
      if (Math.abs(latestAmount - usual) >= Math.max(100_00, Math.abs(usual) * 0.1)) {
        decisions.push({
          ...base,
          key: `amount-changed:${category.id}`,
          kind: 'amount-changed',
          include: true,
          reason: 'kwota zmieniła się w ostatnich miesiącach – wybierz nową',
        })
      }
    }
  }
  return decisions
}

/** Pozycje, które kreator pomija sam (koniec wpłat, brak wpisów) – nie zajmują miejsca w „Do decyzji”. */
export const isEnded = (decision: PlanDecision): boolean => decision.kind === 'finished' || decision.kind === 'empty'

// ---------------------------------------------------------------------------
// Generowanie planu roku
// ---------------------------------------------------------------------------

/** Stan jednej kategorii w kreatorze. */
export interface CategoryState {
  category: Category
  include: boolean
  amount: Grosze
  /** `null` = co miesiąc. */
  months: Month[] | null
  /** Ostatni miesiąc (rata); `null` = bez ograniczenia. */
  until: Month | null
}

/** Nowa pozycja dodana w kreatorze (ma już id, żeby wpisy mogły go użyć). */
export interface NewPlanItem {
  id: Id
  name: string
  kind: 'expense' | 'income'
  groupId: Id | null
  accounting: Accounting
  includeInBalance: boolean
  amount: Grosze
  frequency: PlanFrequency
  months: Month[]
  /** Pierwszy miesiąc w docelowym roku. */
  from: Month
  /** Ostatni miesiąc (`null` = grudzień). */
  to: Month | null
  method: PaymentMethod
  variable: boolean
}

export interface YearPlanSettings {
  /** Cel nadpłaty w roku. */
  overpaymentTarget: Grosze
  /** Docelowy stan oszczędności. */
  savingsTarget: Grosze
  monthlyBudget: Grosze
  safetyBuffer: Grosze
}

export interface GenerateInput {
  targetYear: number
  states: readonly CategoryState[]
  newItems: readonly NewPlanItem[]
  settings: YearPlanSettings
  /** Kolejność pierwszej nowej kategorii. */
  nextOrder: number
  existingGoals?: readonly Goal[]
  accounts?: readonly Account[]
  /** Istniejące reguły – dopasowane dostają to samo id (ponowne uruchomienie nie tworzy duplikatów). */
  existingRules?: readonly PlanRule[]
}

export interface PlannedEntry {
  categoryId: Id
  year: number
  month: Month
  planned: Grosze
  method: PaymentMethod | null
}

export interface PlannedRule {
  id?: Id
  categoryId: Id
  amount: Grosze
  frequency: PlanFrequency
  months: Month[]
  from: YearMonth
  to: YearMonth | null
}

export interface PlannedCategoryUpdate {
  id: Id
  defaultAmount: Grosze
}

export interface PlannedNewCategory {
  id: Id
  name: string
  kind: 'expense' | 'income'
  groupId: Id | null
  accounting: Accounting
  includeInBalance: boolean
  defaultAmount: Grosze
  order: number
  method: PaymentMethod
  variable: boolean
}

export interface PlannedGoal {
  id?: Id
  year: number
  type: GoalType
  categoryId: Id | null
  accountId: Id | null
  target: Grosze
}

export interface YearPlanForecast {
  /** Średnio na miesiąc (roczna suma / 12). */
  income: Grosze
  fixedExpenses: Grosze
  goals: Grosze
  budget: Grosze
  surplus: Grosze
  bufferOk: boolean
  /** Ile brakuje do bezpiecznego zapasu. */
  bufferMissing: Grosze
  /** Ile zostaje ponad zapas. */
  overBuffer: Grosze
  /** Maksymalna roczna nadpłata przy zachowanym zapasie. */
  maxOverpayment: Grosze
}

export interface YearPlanDraft {
  categoryUpdates: PlannedCategoryUpdate[]
  newCategories: PlannedNewCategory[]
  entries: PlannedEntry[]
  budgets: { year: number; month: Month; amount: Grosze }[]
  planRules: PlannedRule[]
  goals: PlannedGoal[]
  safetyBuffer: Grosze
  forecast: YearPlanForecast
}

/**
 * Zamienia stan kreatora (decyzje, nowe pozycje, cele, ustawienia) na gotowy plan:
 * wpisy (planned = amount) i reguły PlanRule, zaktualizowane kategorie, budżety, cele i ustawienia.
 * Pomija wpisy o kwocie 0 i miesiące poza zakresem reguły.
 */
export function generateYearPlan(input: GenerateInput): YearPlanDraft {
  const { targetYear } = input
  const entries: PlannedEntry[] = []
  const planRules: PlannedRule[] = []
  const categoryUpdates: PlannedCategoryUpdate[] = []
  const newCategories: PlannedNewCategory[] = []
  const at = (month: Month): YearMonth => ({ year: targetYear, month })

  const addCells = (
    categoryId: Id,
    amount: Grosze,
    months: Month[] | null,
    from: Month,
    until: Month | null,
    method: PaymentMethod | null,
  ) => {
    if (amount === 0) return
    for (const month of months ?? MONTHS) {
      if (month < from) continue
      if (until !== null && month > until) continue
      entries.push({ categoryId, year: targetYear, month, planned: amount, method })
    }
  }

  for (const state of input.states) {
    if (!state.include || state.category.kind === 'tracker' || state.amount === 0) continue
    if (state.months !== null && state.months.length === 0) continue
    addCells(state.category.id, state.amount, state.months, 1, state.until, state.category.method)
    const existingRule = input.existingRules?.find(
      (rule) => rule.categoryId === state.category.id && rule.from.year === targetYear && !rule.deletedAt,
    )
    planRules.push({
      id: existingRule?.id,
      categoryId: state.category.id,
      amount: state.amount,
      frequency: state.months === null ? 'monthly' : 'months',
      months: state.months ?? [],
      from: at(1),
      to: state.until === null ? null : at(state.until),
    })
    if (state.amount !== state.category.defaultAmount) {
      categoryUpdates.push({ id: state.category.id, defaultAmount: state.amount })
    }
  }

  let order = input.nextOrder
  for (const item of input.newItems) {
    if (item.amount === 0) continue
    const last = item.to ?? 12
    const months =
      item.frequency === 'once'
        ? [item.from]
        : item.frequency === 'months'
          ? item.months.filter((m) => m >= item.from && m <= last).sort((a, b) => a - b)
          : null
    addCells(item.id, item.amount, months, item.from, item.frequency === 'monthly' ? last : null, item.method)
    planRules.push({
      categoryId: item.id,
      amount: item.amount,
      frequency: item.frequency,
      months: months ?? [],
      from: at(item.from),
      to: at(item.frequency === 'once' ? item.from : last),
    })
    newCategories.push({
      id: item.id,
      name: item.name,
      kind: item.kind,
      groupId: item.groupId,
      accounting: item.accounting,
      includeInBalance: item.includeInBalance,
      defaultAmount: item.amount,
      order: order++,
      method: item.method,
      variable: item.variable,
    })
  }

  // Prognoza: średnio na miesiąc z rocznych sum.
  const kind = new Map<Id, { kind: 'expense' | 'income'; accounting: Accounting; includeInBalance: boolean }>()
  for (const state of input.states) {
    if (state.category.kind === 'tracker') continue
    kind.set(state.category.id, {
      kind: state.category.kind,
      accounting: state.category.kind === 'expense' ? state.category.accounting : 'regular',
      includeInBalance: state.category.kind === 'income' ? state.category.includeInBalance : false,
    })
  }
  for (const item of input.newItems) {
    kind.set(item.id, { kind: item.kind, accounting: item.accounting, includeInBalance: item.includeInBalance })
  }

  let income = 0
  let fixed = 0
  let goals = 0
  for (const entry of entries) {
    const k = kind.get(entry.categoryId)
    if (!k) continue
    if (k.kind === 'income') {
      if (k.includeInBalance) income += entry.planned
    } else if (k.accounting === 'savings') goals += entry.planned
    else fixed += entry.planned
  }
  const budgetYear = input.settings.monthlyBudget * 12
  const surplusYear = income - fixed - goals - budgetYear
  const monthly = (value: Grosze) => Math.round(value / 12)
  const surplus = monthly(surplusYear)
  const buffer = input.settings.safetyBuffer
  const overBuffer = Math.max(0, surplus - buffer)
  const goalsMonthly = monthly(goals)

  const forecast: YearPlanForecast = {
    income: monthly(income),
    fixedExpenses: monthly(fixed),
    goals: goalsMonthly,
    budget: input.settings.monthlyBudget,
    surplus,
    bufferOk: surplus >= buffer,
    bufferMissing: Math.max(0, buffer - surplus),
    overBuffer,
    maxOverpayment: (goalsMonthly + overBuffer) * 12,
  }

  const goalsList: PlannedGoal[] = []
  const savingsState = [...input.states]
    .filter((s) => s.include && s.category.kind === 'expense' && s.category.accounting === 'savings')
    .sort((a, b) => b.amount - a.amount)[0]
  if (input.settings.overpaymentTarget > 0 && savingsState) {
    const existing = input.existingGoals?.find(
      (g) => g.year === targetYear && g.type === 'contributions' && g.categoryId === savingsState.category.id,
    )
    goalsList.push({
      id: existing?.id,
      year: targetYear,
      type: 'contributions',
      categoryId: savingsState.category.id,
      accountId: null,
      target: input.settings.overpaymentTarget,
    })
  }
  const savingsAccount = input.accounts?.find((a) => a.type === 'savings')
  if (input.settings.savingsTarget > 0 && savingsAccount) {
    const existing = input.existingGoals?.find(
      (g) => g.year === targetYear && g.type === 'balance' && g.accountId === savingsAccount.id,
    )
    goalsList.push({
      id: existing?.id,
      year: targetYear,
      type: 'balance',
      categoryId: null,
      accountId: savingsAccount.id,
      target: input.settings.savingsTarget,
    })
  }

  return {
    categoryUpdates,
    newCategories,
    entries,
    budgets: MONTHS.map((month) => ({ year: targetYear, month, amount: input.settings.monthlyBudget })),
    planRules,
    goals: goalsList,
    safetyBuffer: buffer,
    forecast,
  }
}
