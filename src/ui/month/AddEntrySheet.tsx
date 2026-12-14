import { useState, type FormEvent } from 'react'
import type { CategoryInput, EntryInput, PlanRuleInput } from '../../data'
import { parsePLN, toInputValue } from '../../domain/money'
import { ACCOUNTING_LABELS, ACCOUNTING_ORDER, groupIntoSections, sectionInfos } from '../../domain/groups'
import { inheritedMethod, MONTH_NAMES } from '../../domain/monthView'
import { nameKey } from '../../domain/names'
import { ruleMonthsInYear } from '../../domain/planRules'
import type { Accounting, Category, Entry, Group, Id, Month, PlanFrequency } from '../../domain/types'
import Sheet from '../Sheet'

interface Props {
  year: number
  month: Month
  categories: readonly Category[]
  groups: readonly Group[]
  addable: readonly Category[]
  /** Wpisy roku – pomijamy miesiące, które już mają wpis. */
  entries: readonly Entry[]
  onSaveEntries: (inputs: EntryInput[]) => Promise<Entry[]>
  onSaveCategory: (input: CategoryInput) => Promise<Category>
  onSavePlanRule: (input: PlanRuleInput) => Promise<unknown>
  lastEntryBefore: (categoryId: Id, month: Month) => Promise<Entry | undefined>
  onClose: () => void
}

type Mode = 'existing' | 'new'

const toggleIn = <T,>(set: Set<T>, value: T): Set<T> => {
  const next = new Set(set)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return next
}

/**
 * „Dodaj pozycję od tego miesiąca": wybór istniejącej pozycji albo nowej, kwota i częstotliwość
 * (jednorazowo / co miesiąc od–do / wybrane miesiące). Zapisuje regułę planu i wpisy na resztę roku.
 */
export default function AddEntrySheet({
  year,
  month,
  categories,
  groups,
  addable,
  entries,
  onSaveEntries,
  onSaveCategory,
  onSavePlanRule,
  lastEntryBefore,
  onClose,
}: Props) {
  const [mode, setMode] = useState<Mode>(addable.length > 0 ? 'existing' : 'new')
  const [categoryId, setCategoryId] = useState(addable[0]?.id ?? '')
  const [amountText, setAmountText] = useState(addable[0] ? toInputValue(addable[0].defaultAmount) : '')
  const [name, setName] = useState('')
  // Sekcja nowej pozycji: 'income', 'tracker' albo id grupy wydatków.
  const sections = sectionInfos(groups).filter((s) => s.id !== 'ungrouped')
  const [section, setSection] = useState(groups[0]?.id ?? 'income')
  const [accounting, setAccounting] = useState<Accounting>('regular')
  const kind = section === 'income' ? 'income' : section === 'tracker' ? 'tracker' : 'expense'
  const [includeInBalance, setIncludeInBalance] = useState(true)
  const [saveAsDefault, setSaveAsDefault] = useState(true)
  const [frequency, setFrequency] = useState<PlanFrequency>('once')
  const [endMonth, setEndMonth] = useState<Month>(12)
  const [selectedMonths, setSelectedMonths] = useState<Set<Month>>(new Set([month]))
  const [standingOrder, setStandingOrder] = useState(false)
  const [variable, setVariable] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const amount = parsePLN(amountText)
  const endYear = endMonth < month ? year + 1 : year

  function pickCategory(id: string) {
    setCategoryId(id)
    const c = addable.find((x) => x.id === id)
    if (c) setAmountText(toInputValue(c.defaultAmount))
  }

  async function createCategory(trimmed: string, amount: number): Promise<Category> {
    const base = {
      name: trimmed,
      defaultAmount: saveAsDefault ? amount : 0,
      order: Math.max(0, ...categories.map((c) => c.order)) + 1,
      archived: false,
      method: standingOrder ? ('standing_order' as const) : ('manual' as const),
      variable,
    }
    if (kind === 'income') return onSaveCategory({ ...base, kind: 'income', includeInBalance })
    if (kind === 'tracker') return onSaveCategory({ ...base, kind: 'tracker' })
    return onSaveCategory({ ...base, kind: 'expense', accounting, groupId: section })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (amount === null) return setError('Wpisz kwotę, np. 1 234,56')
    setBusy(true)
    try {
      let id = categoryId
      let method: Entry['method'] = standingOrder ? 'standing_order' : null
      if (mode === 'new') {
        const trimmed = name.trim()
        if (!trimmed) return setError('Podaj nazwę pozycji')
        if (categories.some((c) => c.kind === kind && nameKey(c.name) === nameKey(trimmed))) {
          return setError('Taka pozycja już istnieje – wybierz ją z listy istniejących.')
        }
        id = (await createCategory(trimmed, amount)).id
      } else {
        if (!id) return setError('Wybierz pozycję')
        // Sposób płatności dziedziczony z ostatniego wpisu tej kategorii (także z poprzedniego roku).
        method = inheritedMethod(await lastEntryBefore(id, month))
        if (standingOrder) method = 'standing_order'
      }

      const from = { year, month }
      const rule: PlanRuleInput = {
        categoryId: id,
        amount,
        frequency,
        months: frequency === 'months' ? [...selectedMonths].sort((a, b) => a - b) : [],
        from,
        to: frequency === 'monthly' ? { year: endYear, month: endMonth } : frequency === 'once' ? from : { year, month: 12 },
      }
      await onSavePlanRule(rule)

      const existing = new Set(
        entries.filter((entry) => entry.categoryId === id && entry.year === year).map((entry) => entry.month),
      )
      const months = ruleMonthsInYear(rule, year).filter((m) => !existing.has(m))
      if (months.length > 0) {
        await onSaveEntries(
          months.map((m) => ({
            categoryId: id,
            year,
            month: m,
            amount,
            planned: amount,
            paid: false,
            method,
            note: '',
          })),
        )
      }
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="Dodaj pozycję" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="segmented" role="group" aria-label="Rodzaj pozycji">
          <button type="button" aria-pressed={mode === 'existing'} disabled={addable.length === 0} onClick={() => setMode('existing')}>
            Istniejąca
          </button>
          <button type="button" aria-pressed={mode === 'new'} onClick={() => setMode('new')}>
            Nowa
          </button>
        </div>

        {mode === 'existing' ? (
          <label className="field">
            <span>Pozycja</span>
            <select value={categoryId} onChange={(e) => pickCategory(e.target.value)}>
              {groupIntoSections(addable, (c) => c, groups).map((g) => (
                <optgroup key={g.id} label={g.label}>
                  {g.items.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label className="field">
              <span>Nazwa</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
            </label>
            <label className="field">
              <span>Grupa</span>
              <select value={section} onChange={(e) => setSection(e.target.value)}>
                {sections.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.kind === 'expense' ? g.label : `${g.label} (${g.kind === 'income' ? 'przychód' : 'saldo'})`}
                  </option>
                ))}
              </select>
            </label>
            {kind === 'expense' && (
              <label className="field">
                <span>Rozliczenie</span>
                <select value={accounting} onChange={(e) => setAccounting(e.target.value as Accounting)}>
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
                <input type="checkbox" checked={includeInBalance} onChange={(e) => setIncludeInBalance(e.target.checked)} />
                Wlicza się do bilansu
              </label>
            )}
          </>
        )}

        <label className="field">
          <span>{mode === 'new' && kind === 'tracker' ? 'Wartość' : 'Kwota'}</span>
          <input inputMode="decimal" autoComplete="off" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
        </label>
        {mode === 'new' && (
          <label className="check">
            <input type="checkbox" checked={saveAsDefault} onChange={(e) => setSaveAsDefault(e.target.checked)} />
            Ustaw jako kwotę domyślną
          </label>
        )}

        <fieldset className="choice frequency">
          <legend>Częstotliwość</legend>
          <label>
            <input type="radio" name="frequency" checked={frequency === 'once'} onChange={() => setFrequency('once')} />
            Jednorazowo (ten miesiąc)
          </label>
          <label>
            <input type="radio" name="frequency" checked={frequency === 'monthly'} onChange={() => setFrequency('monthly')} />
            Co miesiąc od–do
          </label>
          <label>
            <input type="radio" name="frequency" checked={frequency === 'months'} onChange={() => setFrequency('months')} />
            Wybrane miesiące
          </label>

          {frequency === 'monthly' && (
            <label className="field">
              <span>
                Do: {MONTH_NAMES[endMonth - 1]} {endYear}
              </span>
              <select value={endMonth} onChange={(e) => setEndMonth(Number(e.target.value))}>
                {MONTH_NAMES.map((n, i) => (
                  <option key={n} value={i + 1}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          {frequency === 'months' && (
            <div className="month-picker" role="group" aria-label="Miesiące">
              {MONTH_NAMES.map((n, i) => (
                <label key={n} className="check">
                  <input
                    type="checkbox"
                    checked={selectedMonths.has(i + 1)}
                    onChange={() => setSelectedMonths((prev) => toggleIn(prev, i + 1))}
                  />
                  {n.slice(0, 3)}
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <label className="check">
          <input type="checkbox" checked={standingOrder} onChange={(e) => setStandingOrder(e.target.checked)} />
          Zlecenie stałe
        </label>
        <label className="check">
          <input type="checkbox" checked={variable} onChange={(e) => setVariable(e.target.checked)} />
          Kwota zmienna (w planie to szacunek)
        </label>

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Anuluj
          </button>
          <button type="submit" className="primary" disabled={busy}>
            Dodaj
          </button>
        </div>
      </form>
    </Sheet>
  )
}
