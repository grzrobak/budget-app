import { describe, expect, it } from 'vitest'
import { detectDecisions, generateYearPlan, type CategoryState, type GenerateInput, type NewPlanItem } from './yearPlan'
import type { Account, Category, Entry, PlanRule } from './types'

// Zmyślone dane.

const cat = (over: Partial<Category> & { id: string; kind: Category['kind'] }): Category =>
  ({
    name: over.id,
    defaultAmount: 0,
    order: 1,
    archived: false,
    method: 'manual',
    variable: false,
    updatedAt: 0,
    ...(over.kind === 'expense' ? { accounting: 'regular', groupId: 'g' } : {}),
    ...(over.kind === 'income' ? { includeInBalance: true } : {}),
    ...over,
  }) as Category

const entry = (categoryId: string, year: number, month: number, amount: number): Entry => ({
  id: `${categoryId}-${year}-${month}`,
  categoryId,
  year,
  month,
  planned: amount,
  amount,
  paid: true,
  method: null,
  note: '',
  updatedAt: 0,
})

const rule = (over: Partial<PlanRule> & { categoryId: string }): PlanRule => ({
  id: `r-${over.categoryId}`,
  amount: 1000_00,
  frequency: 'monthly',
  months: [],
  from: { year: 2026, month: 1 },
  to: null,
  updatedAt: 0,
  ...over,
})

const everyMonth = (categoryId: string, year: number, amount: number): Entry[] =>
  Array.from({ length: 12 }, (_, i) => entry(categoryId, year, i + 1, amount))

describe('detectDecisions – przypadki do decyzji', () => {
  const categories: Category[] = [
    cat({ id: 'czynsz', kind: 'expense' }),
    cat({ id: 'rata', kind: 'expense' }),
    cat({ id: 'stare', kind: 'expense' }),
    cat({ id: 'zero', kind: 'expense' }),
    cat({ id: 'puste', kind: 'expense' }),
    cat({ id: 'wakacje', kind: 'expense' }),
    cat({ id: 'drogi', kind: 'expense' }),
    cat({ id: 'zmienny', kind: 'expense', variable: true }),
    cat({ id: 'urwane', kind: 'expense' }),
    cat({ id: 'pensja', kind: 'income' }),
  ]
  const entries: Entry[] = [
    ...everyMonth('czynsz', 2026, 1000_00),
    ...everyMonth('rata', 2026, 500_00),
    ...Array.from({ length: 6 }, (_, i) => entry('stare', 2026, i + 1, 300_00)),
    ...Array.from({ length: 9 }, (_, i) => entry('zero', 2026, i + 1, 200_00)),
    ...Array.from({ length: 3 }, (_, i) => entry('zero', 2026, i + 10, 0)),
    entry('wakacje', 2026, 7, 2000_00),
    entry('wakacje', 2026, 8, 2000_00),
    entry('drogi', 2026, 1, 1000_00),
    entry('drogi', 2026, 2, 1000_00),
    entry('drogi', 2026, 3, 1000_00),
    ...Array.from({ length: 9 }, (_, i) => entry('drogi', 2026, i + 4, i < 4 ? 1000_00 : 1800_00)),
    ...everyMonth('zmienny', 2026, 200_00).map((e) => (e.month === 12 ? { ...e, amount: 600_00 } : e)),
    ...Array.from({ length: 8 }, (_, i) => entry('urwane', 2026, i + 1, 150_00)),
    ...everyMonth('pensja', 2026, 8000_00),
  ]
  const previousEntries: Entry[] = [entry('wakacje', 2025, 7, 1500_00), entry('wakacje', 2025, 8, 1500_00), ...everyMonth('urwane', 2025, 150_00)]
  const planRules: PlanRule[] = [
    rule({ categoryId: 'rata' }), // bez daty końca
    rule({ categoryId: 'stare', to: { year: 2026, month: 6 } }),
  ]
  const decisions = detectDecisions({
    targetYear: 2027,
    today: { year: 2026, month: 12 },
    categories,
    entries,
    previousEntries,
    planRules,
  })
  const of = (id: string) => decisions.find((d) => d.category.id === id)

  it('zakończone raty i pozycje bez kwot są domyślnie usuwane', () => {
    expect(of('stare')).toMatchObject({ kind: 'finished', include: false })
    expect(of('zero')).toMatchObject({ kind: 'finished', include: false })
    expect(of('puste')).toMatchObject({ kind: 'empty', include: false })
    // Płacone przez cały poprzedni rok, w tym roku brak wpisów od września – koniec wpłat, nie sezon.
    expect(of('urwane')).toMatchObject({ kind: 'finished', include: false, reason: 'ostatnia wpłata 08.2026' })
  })

  it('w trakcie roku: pozycja z kwotą w przyszłych miesiącach nie jest zakończona', () => {
    const midYear = detectDecisions({
      targetYear: 2027,
      today: { year: 2026, month: 6 },
      categories: [cat({ id: 'wakacje', kind: 'expense' })],
      entries: [entry('wakacje', 2026, 7, 2000_00)],
      previousEntries: [],
      planRules: [],
    })
    expect(midYear.some((d) => d.kind === 'finished')).toBe(false)
  })

  it('rata bez daty końca prosi o ostatnią ratę', () => {
    expect(of('rata')).toMatchObject({ kind: 'no-end', include: true, until: 12 })
  })

  it('sezonowy wydatek powtarza się w tych samych miesiącach', () => {
    expect(of('wakacje')).toMatchObject({ kind: 'seasonal', include: true, months: [7, 8] })
  })

  it('zmiana kwoty w ostatnich miesiącach', () => {
    expect(of('drogi')).toMatchObject({ kind: 'amount-changed', include: true, amount: 1800_00 })
  })

  it('zwykłe pozycje nie trafiają do decyzji', () => {
    expect(of('zmienny')).toBeUndefined()
    expect(of('czynsz')).toBeUndefined()
    expect(of('pensja')).toBeUndefined()
  })
})

describe('generateYearPlan – plan nowego roku', () => {
  const states: CategoryState[] = [
    { category: cat({ id: 'czynsz', kind: 'expense' }), include: true, amount: 1200_00, months: null, until: null },
    { category: cat({ id: 'rata', kind: 'expense' }), include: true, amount: 500_00, months: null, until: 6 },
    { category: cat({ id: 'wakacje', kind: 'expense' }), include: true, amount: 2000_00, months: [7, 8], until: null },
    {
      category: cat({ id: 'nadpłata', kind: 'expense', accounting: 'savings' }),
      include: true,
      amount: 1000_00,
      months: null,
      until: null,
    },
    { category: cat({ id: 'pensja', kind: 'income' }), include: true, amount: 12000_00, months: null, until: null },
    { category: cat({ id: 'pomijana', kind: 'expense' }), include: false, amount: 999_00, months: null, until: null },
  ]
  const regular: NewPlanItem = {
    id: 'nowa-regularna',
    name: 'Nowa regularna',
    kind: 'expense',
    groupId: 'g',
    accounting: 'regular',
    includeInBalance: false,
    amount: 100_00,
    frequency: 'monthly',
    months: [],
    from: 2,
    to: 4,
    method: 'manual',
    variable: false,
  }
  const once: NewPlanItem = { ...regular, id: 'nowa-once', name: 'Nowa raz', frequency: 'once', from: 3, to: null }
  const input: GenerateInput = {
    targetYear: 2027,
    states,
    newItems: [regular, once],
    settings: { overpaymentTarget: 6000_00, savingsTarget: 50000_00, monthlyBudget: 5000_00, safetyBuffer: 2500_00 },
    nextOrder: 10,
    existingGoals: [],
    accounts: [{ id: 'a1', name: 'Oszczędności', type: 'savings', flows: [], monthlyDelta: 0, updatedAt: 0 } as Account],
  }
  const draft = generateYearPlan(input)

  it('generuje wpisy z reguł: co miesiąc, wybrane miesiące, do ostatniej raty', () => {
    const months = (categoryId: string) =>
      draft.entries.filter((e) => e.categoryId === categoryId).map((e) => e.month)
    expect(months('czynsz')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(months('rata')).toEqual([1, 2, 3, 4, 5, 6])
    expect(months('wakacje')).toEqual([7, 8])
    expect(months('nowa-regularna')).toEqual([2, 3, 4])
    expect(months('nowa-once')).toEqual([3])
    expect(months('pomijana')).toEqual([])
    // planned = amount
    expect(draft.entries.find((e) => e.categoryId === 'czynsz')).toMatchObject({ planned: 1200_00, year: 2027 })
  })

  it('reguły planu odzwierciedlają wpisy', () => {
    const of = (id: string) => draft.planRules.find((r) => r.categoryId === id)
    expect(of('czynsz')).toMatchObject({ frequency: 'monthly', to: null, from: { year: 2027, month: 1 } })
    expect(of('rata')).toMatchObject({ frequency: 'monthly', to: { year: 2027, month: 6 } })
    expect(of('wakacje')).toMatchObject({ frequency: 'months', months: [7, 8] })
    expect(of('nowa-once')).toMatchObject({ frequency: 'once', from: { year: 2027, month: 3 }, to: { year: 2027, month: 3 } })
  })

  it('aktualizuje kwotę domyślną tylko, gdy zmieniono ją w podglądzie', () => {
    expect(draft.categoryUpdates).toEqual([
      { id: 'czynsz', defaultAmount: 1200_00 },
      { id: 'rata', defaultAmount: 500_00 },
      { id: 'wakacje', defaultAmount: 2000_00 },
      { id: 'nadpłata', defaultAmount: 1000_00 },
      { id: 'pensja', defaultAmount: 12000_00 },
    ])
  })

  it('nowe kategorie dostają id, kolejność i pola modelu', () => {
    expect(draft.newCategories.map((c) => [c.id, c.order])).toEqual([
      ['nowa-regularna', 10],
      ['nowa-once', 11],
    ])
    expect(draft.newCategories[0]).toMatchObject({ kind: 'expense', groupId: 'g', method: 'manual' })
  })

  it('budżety na wszystkie miesiące i cele (nadpłata + stan oszczędności)', () => {
    expect(draft.budgets).toHaveLength(12)
    expect(draft.budgets.every((b) => b.amount === 5000_00 && b.year === 2027)).toBe(true)
    expect(draft.goals).toEqual([
      { id: undefined, year: 2027, type: 'contributions', categoryId: 'nadpłata', accountId: null, target: 6000_00 },
      { id: undefined, year: 2027, type: 'balance', categoryId: null, accountId: 'a1', target: 50000_00 },
    ])
  })

  it('ponowne uruchomienie aktualizuje istniejące reguły (to samo id)', () => {
    const existingRule = rule({ id: 'stara-regula', categoryId: 'czynsz', from: { year: 2027, month: 1 } })
    const again = generateYearPlan({ ...input, existingRules: [existingRule] })
    expect(again.planRules.find((r) => r.categoryId === 'czynsz')?.id).toBe('stara-regula')
    expect(again.planRules.find((r) => r.categoryId === 'rata')?.id).toBeUndefined()
  })

  it('prognoza miesiąca: średnie z rocznych sum i ocena zapasu', () => {
    expect(draft.forecast).toMatchObject({
      income: 12000_00,
      budget: 5000_00,
      goals: 1000_00,
      bufferOk: true,
    })
    expect(draft.forecast.overBuffer).toBe(draft.forecast.surplus - 2500_00)
    expect(draft.forecast.maxOverpayment).toBe((1000_00 + draft.forecast.overBuffer) * 12)
  })

  it('prognoza: brak zapasu i maksymalna nadpłata', () => {
    const forecast = generateYearPlan({
      targetYear: 2027,
      states: [
        { category: cat({ id: 'pensja', kind: 'income' }), include: true, amount: 1000_00, months: null, until: null },
        { category: cat({ id: 'czynsz', kind: 'expense' }), include: true, amount: 400_00, months: null, until: null },
        {
          category: cat({ id: 'nadpłata', kind: 'expense', accounting: 'savings' }),
          include: true,
          amount: 100_00,
          months: null,
          until: null,
        },
      ],
      newItems: [],
      settings: { overpaymentTarget: 0, savingsTarget: 0, monthlyBudget: 300_00, safetyBuffer: 300_00 },
      nextOrder: 1,
    }).forecast
    expect(forecast).toEqual({
      income: 1000_00,
      fixedExpenses: 400_00,
      goals: 100_00,
      budget: 300_00,
      surplus: 200_00,
      bufferOk: false,
      bufferMissing: 100_00,
      overBuffer: 0,
      maxOverpayment: 1200_00,
    })
  })
})
