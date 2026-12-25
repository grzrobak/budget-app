import { useEffect, useMemo, useState } from 'react'
import { repository, toCategoryInput, type CategoryInput } from '../../data'
import { ACCOUNTING_LABELS, ACCOUNTING_ORDER, groupIntoSections } from '../../domain/groups'
import { formatZl, parsePLN, toInputValue, type Grosze } from '../../domain/money'
import { MONTH_NAMES, pluralPl } from '../../domain/monthView'
import type {
  Account,
  Accounting,
  Category,
  Goal,
  Group,
  Id,
  Month,
  PlanFrequency,
  PlanRule,
  Settings,
} from '../../domain/types'
import { detectDecisions, generateYearPlan, isEnded, type NewPlanItem, type PlanDecision } from '../../domain/yearPlan'
import { MONTHS_SHORT } from '../months'

interface Props {
  /** Rok, z którego bierzemy dane; plan powstaje na rok następny. */
  sourceYear: number
  onDone: (targetYear: number) => void
  onCancel: () => void
}

interface Loaded {
  targetYear: number
  categories: Category[]
  groups: Group[]
  decisions: PlanDecision[]
  planRules: PlanRule[]
  accounts: Account[]
  existingGoals: Goal[]
  settings: Settings
  decemberBudget: Grosze | null
}

interface NewItemForm {
  name: string
  /** Id grupy wydatków albo 'income'. */
  section: string
  amount: string
  frequency: PlanFrequency
  from: Month
  to: Month
  months: Month[]
  standingOrder: boolean
  variable: boolean
  accounting: Accounting
  includeInBalance: boolean
}

const MONTHS: Month[] = Array.from({ length: 12 }, (_, i) => i + 1)

const toggleMonth = (months: readonly Month[], month: Month): Month[] =>
  months.includes(month) ? months.filter((m) => m !== month) : [...months, month].sort((a, b) => a - b)

const monthsText = (months: readonly Month[]): string => months.map((m) => MONTHS_SHORT[m - 1]).join(', ')

/**
 * Kreator planu nowego roku (SPEC „Plan nowego roku"):
 * do decyzji → nowe pozycje → przechodzą bez zmian → cele i ustawienia → prognoza → „Utwórz plan".
 * Zapis tworzy wpisy z reguł PlanRule w jednej transakcji.
 */
export default function NewYearPanel({ sourceYear, onDone, onCancel }: Props) {
  const targetYear = sourceYear + 1
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Decyzje i kwoty (tekst pól – pusty/niepoprawny = wartość domyślna)
  const [included, setIncluded] = useState<Record<Id, boolean>>({})
  const [amounts, setAmounts] = useState<Record<Id, string>>({})
  const [monthsChoice, setMonthsChoice] = useState<Record<Id, Month[] | null>>({})
  const [until, setUntil] = useState<Record<Id, Month | null>>({})
  const [newItems, setNewItems] = useState<NewPlanItem[]>([])
  // Cele i ustawienia
  const [overpaymentTarget, setOverpaymentTarget] = useState('0,00')
  const [savingsTarget, setSavingsTarget] = useState('0,00')
  const [monthlyBudget, setMonthlyBudget] = useState('0,00')
  const [safetyBuffer, setSafetyBuffer] = useState('0,00')
  // Formularz nowej pozycji
  const emptyForm = (): NewItemForm => ({
    name: '',
    section: '',
    amount: '',
    frequency: 'monthly',
    from: 1,
    to: 12,
    months: [],
    standingOrder: false,
    variable: false,
    accounting: 'regular',
    includeInBalance: true,
  })
  const [form, setForm] = useState<NewItemForm>(emptyForm)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [categories, groups, entries, previousEntries, planRules, accounts, settings, sourceBudgets, existingGoals] =
        await Promise.all([
          repository.listCategories(),
          repository.listGroups(),
          repository.listEntries(sourceYear),
          repository.listEntries(sourceYear - 1),
          repository.listPlanRules(),
          repository.listAccounts(),
          repository.getSettings(),
          repository.listMonthBudgets(sourceYear),
          repository.listGoals(targetYear),
        ])
      if (cancelled) return
      const now = new Date()
      const decisions = detectDecisions({
        targetYear,
        today: { year: now.getFullYear(), month: now.getMonth() + 1 },
        categories,
        entries,
        previousEntries,
        planRules,
      })
      setLoaded({
        targetYear,
        categories,
        groups,
        decisions,
        planRules,
        accounts,
        existingGoals,
        settings,
        decemberBudget: sourceBudgets.find((b) => b.month === 12)?.amount ?? null,
      })
      // Bez tego pozycje „Usuń”/zakończone i tak trafiałyby do planu (brak wpisu = przenieś).
      setIncluded(Object.fromEntries(decisions.map((d) => [d.category.id, d.include])))
      setAmounts(Object.fromEntries(decisions.map((d) => [d.category.id, toInputValue(d.amount)])))
      setMonthsChoice(Object.fromEntries(decisions.map((d) => [d.category.id, d.months])))
      setUntil(Object.fromEntries(decisions.map((d) => [d.category.id, d.until])))
      const overpayment = existingGoals.find((g) => g.year === targetYear && g.type === 'contributions')
      const savings = existingGoals.find((g) => g.year === targetYear && g.type === 'balance')
      setOverpaymentTarget(toInputValue(overpayment?.target ?? 0))
      setSavingsTarget(toInputValue(savings?.target ?? 0))
      setMonthlyBudget(toInputValue(sourceBudgets.find((b) => b.month === 12)?.amount ?? 0))
      setSafetyBuffer(toInputValue(settings.safetyBuffer))
      setForm((f) => ({ ...f, section: groups[0]?.id ?? 'income' }))
    })().catch((e: unknown) => setError(String(e)))
    return () => {
      cancelled = true
    }
  }, [sourceYear, targetYear])

  const amountText = (id: Id, fallback: Grosze): string => amounts[id] ?? toInputValue(fallback)
  const amountValue = (id: Id, fallback: Grosze): Grosze => parsePLN(amountText(id, fallback)) ?? fallback
  const setAmount = (id: Id, text: string) => setAmounts((prev) => ({ ...prev, [id]: text }))
  const isIncluded = (id: Id, fallback: boolean): boolean => included[id] ?? fallback
  const monthsOf = (decision: PlanDecision): Month[] | null =>
    decision.category.id in monthsChoice ? monthsChoice[decision.category.id]! : decision.months
  const untilOf = (decision: PlanDecision): Month | null =>
    decision.category.id in until ? until[decision.category.id]! : decision.until

  const draft = useMemo(() => {
    if (!loaded) return null
    const states = loaded.categories
      .filter((c) => c.kind !== 'tracker')
      .map((category) => ({
        category,
        include: included[category.id] ?? true,
        amount: parsePLN(amounts[category.id] ?? '') ?? category.defaultAmount,
        months: category.id in monthsChoice ? monthsChoice[category.id]! : null,
        until: category.id in until ? until[category.id]! : null,
      }))
    return generateYearPlan({
      targetYear,
      states,
      newItems,
      settings: {
        overpaymentTarget: parsePLN(overpaymentTarget) ?? 0,
        savingsTarget: parsePLN(savingsTarget) ?? 0,
        monthlyBudget: parsePLN(monthlyBudget) ?? 0,
        safetyBuffer: parsePLN(safetyBuffer) ?? 0,
      },
      nextOrder: Math.max(0, ...loaded.categories.map((c) => c.order)) + 1,
      existingGoals: loaded.existingGoals,
      accounts: loaded.accounts,
      existingRules: loaded.planRules,
    })
  }, [loaded, included, amounts, monthsChoice, until, newItems, overpaymentTarget, savingsTarget, monthlyBudget, safetyBuffer, targetYear])

  const invalidAmounts = Object.values(amounts).some((text) => parsePLN(text) === null)
  const decisionIds = new Set(loaded?.decisions.map((d) => d.category.id) ?? [])

  function addNewItem() {
    const amount = parsePLN(form.amount)
    if (amount === null || form.name.trim() === '') return
    const kind = form.section === 'income' ? 'income' : 'expense'
    setNewItems((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        name: form.name.trim(),
        kind,
        groupId: kind === 'expense' ? form.section : null,
        accounting: form.accounting,
        includeInBalance: form.includeInBalance,
        amount,
        frequency: form.frequency,
        months: form.frequency === 'months' ? form.months : [],
        from: form.from,
        to: form.frequency === 'once' ? form.from : form.to,
        method: form.standingOrder ? 'standing_order' : 'manual',
        variable: form.variable,
      },
    ])
    setForm((f) => ({ ...emptyForm(), section: f.section }))
  }

  async function create() {
    if (!loaded || !draft) return
    setBusy(true)
    setError(null)
    try {
      const updates = draft.categoryUpdates.map((update) => {
        const category = loaded.categories.find((c) => c.id === update.id)!
        return { ...toCategoryInput(category), defaultAmount: update.defaultAmount }
      })
      const created: CategoryInput[] = draft.newCategories.map((c) =>
        c.kind === 'expense'
          ? {
              id: c.id,
              name: c.name,
              kind: 'expense',
              accounting: c.accounting,
              groupId: c.groupId ?? loaded.groups[0]!.id,
              defaultAmount: c.defaultAmount,
              order: c.order,
              archived: false,
              method: c.method,
              variable: c.variable,
            }
          : {
              id: c.id,
              name: c.name,
              kind: 'income',
              includeInBalance: c.includeInBalance,
              defaultAmount: c.defaultAmount,
              order: c.order,
              archived: false,
              method: c.method,
              variable: c.variable,
            },
      )
      await repository.createYearPlan(
        [...updates, ...created],
        draft.entries.map((e) => ({
          categoryId: e.categoryId,
          year: e.year,
          month: e.month,
          planned: e.planned,
          amount: e.planned,
          paid: false,
          method: e.method,
          note: '',
          includeInBalance: null,
        })),
        draft.budgets,
        {
          planRules: draft.planRules,
          goals: draft.goals,
          settings: { safetyBuffer: draft.safetyBuffer },
        },
      )
      onDone(targetYear)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!loaded || !draft) {
    return (
      <section className="year-plan">
        <button type="button" className="back" onClick={onCancel}>
          ← Anuluj
        </button>
        <h2>Plan na {targetYear}</h2>
        {error ? <p role="alert" className="error">{error}</p> : <p>Wczytywanie…</p>}
      </section>
    )
  }

  const decisions = loaded.decisions.filter((d) => !isEnded(d))
  const ended = loaded.decisions.filter(isEnded)
  const restoredCount = ended.filter((d) => isIncluded(d.category.id, d.include)).length
  const unchanged = loaded.categories.filter((c) => c.kind !== 'tracker' && !decisionIds.has(c.id))
  const unchangedSections = groupIntoSections(unchanged, (c) => c, loaded.groups)
  const kind = form.section === 'income' ? 'income' : 'expense'

  return (
    <section className="year-plan">
      <div className="plan-top">
        <div>
          <p className="plan-step">Na podstawie {sourceYear}</p>
          <h2>Plan na {targetYear}</h2>
          <p className="hint">Nic nie zapisuje się przed „Utwórz plan”.</p>
        </div>
        <button type="button" className="back" onClick={onCancel}>
          Wróć do {sourceYear}
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <div className="plan-layout">
        <div className="plan-main">
      {decisions.length > 0 && (
        <section className="plan-section">
          <h3>Do decyzji ({decisions.length})</h3>
          <ul className="plain decision-list">
            {decisions.map((decision) => {
              const id = decision.category.id
              const checked = isIncluded(id, decision.include)
              const months = monthsOf(decision)
              const lastMonth = untilOf(decision)
              return (
                <li key={decision.key} className="card decision">
                  <div className="decision-head">
                    <strong>{decision.category.name}</strong>
                    <span className="decision-amount">{formatZl(decision.amount)}</span>
                    <div className="segmented" role="group" aria-label={`${decision.category.name}: zostaw czy usuń`}>
                      <button type="button" aria-pressed={!checked} onClick={() => setIncluded((prev) => ({ ...prev, [id]: false }))}>
                        Usuń
                      </button>
                      <button type="button" aria-pressed={checked} onClick={() => setIncluded((prev) => ({ ...prev, [id]: true }))}>
                        Zostaw
                      </button>
                    </div>
                  </div>
                  <p className="hint">{decision.reason}</p>
                  {checked && (
                    <div className="decision-fields">
                      <label className="field">
                        <span>Kwota miesięczna</span>
                        <input
                          inputMode="decimal"
                          value={amountText(id, decision.amount)}
                          onChange={(e) => setAmount(id, e.target.value)}
                          aria-invalid={parsePLN(amountText(id, decision.amount)) === null}
                        />
                      </label>
                      {decision.months && (
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={months !== null}
                            onChange={(e) =>
                              setMonthsChoice((prev) => ({ ...prev, [id]: e.target.checked ? decision.months : null }))
                            }
                          />
                          tylko miesiące: {monthsText(decision.months)}
                        </label>
                      )}
                      {decision.kind === 'no-end' && (
                        <label className="field">
                          <span>Ostatnia rata</span>
                          <select
                            value={lastMonth ?? 12}
                            onChange={(e) => setUntil((prev) => ({ ...prev, [id]: Number(e.target.value) }))}
                          >
                            {MONTHS.map((m) => (
                              <option key={m} value={m}>
                                {MONTH_NAMES[m - 1]}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section className="plan-section">
        <h3>Nowe pozycje ({newItems.length})</h3>
        <details className="card new-item-form">
          <summary>Dodaj nową pozycję</summary>
          <div className="form">
            <label className="field">
              <span>Nazwa</span>
              <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} autoComplete="off" />
            </label>
            <label className="field">
              <span>Grupa</span>
              <select value={form.section} onChange={(e) => setForm((f) => ({ ...f, section: e.target.value }))}>
                {loaded.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
                <option value="income">Przychody</option>
              </select>
            </label>
            {kind === 'expense' && (
              <label className="field">
                <span>Rozliczenie</span>
                <select
                  value={form.accounting}
                  onChange={(e) => setForm((f) => ({ ...f, accounting: e.target.value as Accounting }))}
                >
                  {ACCOUNTING_ORDER.map((a) => (
                    <option key={a} value={a}>
                      {ACCOUNTING_LABELS[a]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {kind === 'income' && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={form.includeInBalance}
                  onChange={(e) => setForm((f) => ({ ...f, includeInBalance: e.target.checked }))}
                />
                Wlicza się do bilansu
              </label>
            )}
            <label className="field">
              <span>Kwota miesięczna</span>
              <input
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                aria-invalid={form.amount !== '' && parsePLN(form.amount) === null}
              />
            </label>
            <div className="field">
              <span>Jak często</span>
              <div className="segmented" role="group" aria-label="Częstotliwość">
                <button type="button" aria-pressed={form.frequency === 'monthly'} onClick={() => setForm((f) => ({ ...f, frequency: 'monthly' }))}>
                  Co miesiąc
                </button>
                <button type="button" aria-pressed={form.frequency === 'months'} onClick={() => setForm((f) => ({ ...f, frequency: 'months' }))}>
                  Wybrane miesiące
                </button>
                <button type="button" aria-pressed={form.frequency === 'once'} onClick={() => setForm((f) => ({ ...f, frequency: 'once' }))}>
                  Jednorazowo
                </button>
              </div>
            </div>
            <div className="inline-fields">
              <label className="field">
                <span>Od</span>
                <select value={form.from} onChange={(e) => setForm((f) => ({ ...f, from: Number(e.target.value) }))}>
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>
                      {MONTH_NAMES[m - 1]}
                    </option>
                  ))}
                </select>
              </label>
              {form.frequency !== 'once' && (
                <label className="field">
                  <span>Do</span>
                  <select value={form.to} onChange={(e) => setForm((f) => ({ ...f, to: Number(e.target.value) }))}>
                    {MONTHS.map((m) => (
                      <option key={m} value={m}>
                        {MONTH_NAMES[m - 1]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {form.frequency === 'months' && (
              <div className="month-picker" role="group" aria-label="Miesiące">
                {MONTH_NAMES.map((name, i) => (
                  <label key={name} className="check">
                    <input
                      type="checkbox"
                      checked={form.months.includes(i + 1)}
                      onChange={() => setForm((f) => ({ ...f, months: toggleMonth(f.months, i + 1) }))}
                    />
                    {name.slice(0, 3)}
                  </label>
                ))}
              </div>
            )}
            <label className="check">
              <input type="checkbox" checked={form.standingOrder} onChange={(e) => setForm((f) => ({ ...f, standingOrder: e.target.checked }))} />
              Zlecenie stałe
            </label>
            <label className="check">
              <input type="checkbox" checked={form.variable} onChange={(e) => setForm((f) => ({ ...f, variable: e.target.checked }))} />
              Kwota zmienna (w planie to szacunek)
            </label>
            <button type="button" onClick={addNewItem} disabled={parsePLN(form.amount) === null || form.name.trim() === ''}>
              Dodaj do planu
            </button>
          </div>
        </details>
        {newItems.length > 0 && (
          <ul className="plain new-items">
            {newItems.map((item) => (
              <li key={item.id}>
                <strong>{item.name}</strong> · {formatZl(item.amount)} ·{' '}
                {item.frequency === 'once'
                  ? MONTH_NAMES[item.from - 1]
                  : item.frequency === 'months'
                    ? monthsText(item.months)
                    : `${MONTH_NAMES[item.from - 1]}–${MONTH_NAMES[(item.to ?? 12) - 1]}`}
                <button type="button" className="link" onClick={() => setNewItems((prev) => prev.filter((x) => x.id !== item.id))}>
                  usuń
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {ended.length > 0 && (
        <section className="plan-section">
          <h3>Zakończone – nie wejdą do planu</h3>
          <details className="card plan-group">
            <summary>
              <span>
                {ended.length - restoredCount} {pluralPl(ended.length - restoredCount, 'pozycja', 'pozycje', 'pozycji')}
              </span>
              <span className="plan-group-meta">sprawdź listę</span>
            </summary>
            <p className="hint">Kwota 0 albo brak wpłat w ostatnim czasie. Zaznacz, jeśli coś ma jednak zostać.</p>
            <ul className="plain">
              {ended.map((decision) => {
                const id = decision.category.id
                const checked = isIncluded(id, decision.include)
                return (
                  <li key={decision.key} className="plan-row">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => setIncluded((prev) => ({ ...prev, [id]: e.target.checked }))}
                      />
                      <span>
                        {decision.category.name}
                        <small className="plan-reason">{decision.reason}</small>
                      </span>
                    </label>
                    {checked && (
                      <input
                        aria-label={`Kwota: ${decision.category.name}`}
                        inputMode="decimal"
                        value={amountText(id, decision.amount)}
                        onChange={(e) => setAmount(id, e.target.value)}
                        aria-invalid={parsePLN(amountText(id, decision.amount)) === null}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          </details>
        </section>
      )}

      <section className="plan-section">
        <h3>Przechodzą bez zmian</h3>
        {unchangedSections.length === 0 && <p className="hint">Brak – wszystkie pozycje wymagają decyzji.</p>}
        {unchangedSections.map((section) => {
          const sum = section.items.reduce((total, c) => total + amountValue(c.id, c.defaultAmount), 0)
          return (
            <details key={section.id} className="card plan-group">
              <summary>
                <span>{section.label}</span>
                <span className="plan-group-meta">
                  {section.items.length} {section.items.length === 1 ? 'pozycja' : 'pozycji'} · {formatZl(sum)}/mies.
                </span>
              </summary>
              <ul className="plain">
                {section.items.map((category) => (
                  <li key={category.id} className="plan-row">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={isIncluded(category.id, true)}
                        onChange={(e) => setIncluded((prev) => ({ ...prev, [category.id]: e.target.checked }))}
                      />
                      {category.name}
                    </label>
                    <input
                      aria-label={`Kwota: ${category.name}`}
                      inputMode="decimal"
                      value={amountText(category.id, category.defaultAmount)}
                      onChange={(e) => setAmount(category.id, e.target.value)}
                      aria-invalid={parsePLN(amountText(category.id, category.defaultAmount)) === null}
                    />
                  </li>
                ))}
              </ul>
            </details>
          )
        })}
      </section>
        </div>

        <aside className="plan-side">
      <section className="plan-section card">
        <h3>Cele i ustawienia</h3>
        <div className="inline-fields">
          <label className="field">
            <span>Cel nadpłaty w roku</span>
            <input inputMode="decimal" value={overpaymentTarget} onChange={(e) => setOverpaymentTarget(e.target.value)} />
          </label>
          <label className="field">
            <span>Docelowy stan oszczędności</span>
            <input inputMode="decimal" value={savingsTarget} onChange={(e) => setSavingsTarget(e.target.value)} />
          </label>
          <label className="field">
            <span>Budżet na życie (mies.)</span>
            <input inputMode="decimal" value={monthlyBudget} onChange={(e) => setMonthlyBudget(e.target.value)} />
          </label>
          <label className="field">
            <span>Bezpieczny zapas</span>
            <input inputMode="decimal" value={safetyBuffer} onChange={(e) => setSafetyBuffer(e.target.value)} />
          </label>
        </div>
      </section>

      <section className="plan-section forecast-card">
        <h3>Prognoza miesiąca w {targetYear}</h3>
        <dl className="forecast-rows">
          <div>
            <dt>Przychody</dt>
            <dd>{formatZl(draft.forecast.income)}</dd>
          </div>
          <div>
            <dt>Wydatki stałe</dt>
            <dd>−{formatZl(draft.forecast.fixedExpenses)}</dd>
          </div>
          <div>
            <dt>Cele (nadpłata + oszczędności)</dt>
            <dd>−{formatZl(draft.forecast.goals)}</dd>
          </div>
          <div>
            <dt>Budżet na życie</dt>
            <dd>−{formatZl(draft.forecast.budget)}</dd>
          </div>
          <div className="forecast-surplus">
            <dt>Nadwyżka</dt>
            <dd className={draft.forecast.surplus < 0 ? 'negative' : undefined}>+{formatZl(draft.forecast.surplus)}</dd>
          </div>
        </dl>
        <p className="forecast-buffer">
          {draft.forecast.bufferOk
            ? `Zapas ${formatZl(parsePLN(safetyBuffer) ?? 0)} zachowany.${
                draft.forecast.overBuffer > 0
                  ? ` Ponad zapas: ${formatZl(draft.forecast.overBuffer)}/mies. – możesz podnieść cel, np. nadpłatę do ${formatZl(draft.forecast.maxOverpayment)} rocznie.`
                  : ''
              }`
            : `Brakuje ${formatZl(draft.forecast.bufferMissing)} do bezpiecznego zapasu.`}
        </p>
        <p className="forecast-note">
          Wyjazdy, samochód i inne większe wydatki planujesz osobno albo płacisz z oszczędności.
        </p>
      </section>

      <button type="button" className="primary add-button" disabled={busy || invalidAmounts} onClick={() => void create()}>
        {busy ? 'Tworzenie planu…' : `Utwórz plan na ${targetYear}`}
      </button>
        </aside>
      </div>
    </section>
  )
}
