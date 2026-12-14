import { useEffect, useMemo, useState } from 'react'
import { repository, toCategoryInput } from '../../data'
import { formatPLN, parsePLN, toInputValue } from '../../domain/money'
import { groupIntoSections } from '../../domain/groups'
import { pluralPl } from '../../domain/monthView'
import { changedDefaults, newYearRows, planNewYear, type NewYearRow } from '../../domain/newYear'
import type { Entry, Group, MonthBudget, PaymentMethod } from '../../domain/types'

interface Props {
  /** Rok, z którego bierzemy budżet grudnia; plan powstaje na rok następny. */
  sourceYear: number
  onDone: (targetYear: number) => void
  onCancel: () => void
}

interface Loaded {
  rows: NewYearRow[]
  groups: Group[]
  decemberBudget: number | null
  existingEntries: Entry[]
  existingBudgets: MonthBudget[]
}

/** Podgląd „Nowy rok”: odznaczanie pozycji i zmiana kwot domyślnych przed utworzeniem planu. */
export default function NewYearPanel({ sourceYear, onDone, onCancel }: Props) {
  const targetYear = sourceYear + 1
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [rows, setRows] = useState<NewYearRow[]>([])
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [categories, groups] = await Promise.all([repository.listCategories(), repository.listGroups()])
      const active = categories.filter((c) => !c.archived && c.kind !== 'tracker')
      const last = await Promise.all(active.map((c) => repository.lastEntryBefore(c.id, targetYear, 1)))
      const methods = new Map<string, PaymentMethod | null>(active.map((c, i) => [c.id, last[i]?.method ?? null]))
      const [sourceBudgets, existingEntries, existingBudgets] = await Promise.all([
        repository.listMonthBudgets(sourceYear),
        repository.listEntries(targetYear),
        repository.listMonthBudgets(targetYear),
      ])
      if (cancelled) return
      const initial = newYearRows(categories, methods)
      setLoaded({
        rows: initial,
        groups,
        decemberBudget: sourceBudgets.find((b) => b.month === 12)?.amount ?? null,
        existingEntries,
        existingBudgets,
      })
      setRows(initial)
      setTexts(Object.fromEntries(initial.map((r) => [r.category.id, toInputValue(r.amount)])))
    })().catch((e: unknown) => setError(String(e)))
    return () => {
      cancelled = true
    }
  }, [sourceYear, targetYear])

  const invalid = rows.some((r) => r.include && parsePLN(texts[r.category.id] ?? '') === null)
  const plan = useMemo(
    () =>
      loaded && !invalid
        ? planNewYear(targetYear, rows, loaded.decemberBudget, loaded.existingEntries, loaded.existingBudgets)
        : null,
    [loaded, rows, invalid, targetYear],
  )

  function update(id: string, patch: Partial<NewYearRow>) {
    setRows((list) => list.map((r) => (r.category.id === id ? { ...r, ...patch } : r)))
  }

  function setText(id: string, text: string) {
    setTexts((t) => ({ ...t, [id]: text }))
    const amount = text.trim() === '' ? 0 : parsePLN(text)
    if (amount !== null) update(id, { amount })
  }

  async function create() {
    if (!plan) return
    setBusy(true)
    try {
      const categories = changedDefaults(rows).map(({ category, amount }) => toCategoryInput({ ...category, defaultAmount: amount }))
      await repository.createYearPlan(categories, plan.entries, plan.budgets)
      onDone(targetYear)
    } catch (e) {
      setError(String(e))
      setBusy(false)
    }
  }

  if (error) return <p role="alert" className="error">Błąd: {error}</p>
  if (!loaded) return <p>Wczytywanie…</p>

  const selected = rows.filter((r) => r.include).length
  const groups = groupIntoSections(rows, (r) => r.category, loaded.groups)

  return (
    <section className="new-year">
      <h2>Nowy rok: plan na {targetYear}</h2>
      <p className="hint">
        Każda zaznaczona pozycja dostanie swoją kwotę w każdym miesiącu {targetYear} jako niezapłacona (sposób płatności z
        ostatniego wpisu). Zmieniona kwota zostanie też zapisana jako nowa kwota domyślna kategorii. Budżet miesięczny:{' '}
        <strong>{loaded.decemberBudget === null ? `brak – grudzień ${sourceYear} nie ma budżetu` : formatPLN(loaded.decemberBudget)}</strong>
        .
      </p>
      {rows.length === 0 && <p className="hint">Brak niezarchiwizowanych kategorii.</p>}

      {groups.map((g) => (
        <fieldset key={g.id} className="new-year-group">
          <legend>{g.label}</legend>
          {g.items.map((r) => {
            const text = texts[r.category.id] ?? ''
            const bad = r.include && parsePLN(text) === null && text.trim() !== ''
            return (
              <div key={r.category.id} className={`new-year-row ${r.include ? '' : 'excluded'}`}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={r.include}
                    onChange={(e) => update(r.category.id, { include: e.target.checked })}
                  />
                  {r.category.name}
                  {r.method === 'standing_order' && <small className="hint"> · zlecenie</small>}
                </label>
                <input
                  className="amount-input"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label={`Kwota miesięczna: ${r.category.name}`}
                  disabled={!r.include}
                  value={text}
                  aria-invalid={bad}
                  onChange={(e) => setText(r.category.id, e.target.value)}
                />
              </div>
            )
          })}
        </fieldset>
      ))}

      {plan && (plan.skippedCells > 0 || plan.skippedBudgets > 0) && (
        <p className="warning">
          W {targetYear} są już dane – nie zostaną nadpisane: pominiemy {plan.skippedCells}{' '}
          {pluralPl(plan.skippedCells, 'komórkę', 'komórki', 'komórek')} z wpisem i {plan.skippedBudgets}{' '}
          {pluralPl(plan.skippedBudgets, 'miesiąc', 'miesiące', 'miesięcy')} z budżetem.
        </p>
      )}

      <div className="actions sticky-actions">
        <button type="button" onClick={onCancel} disabled={busy}>
          Anuluj
        </button>
        <span className="spacer" />
        <button type="button" className="primary" disabled={!plan || busy || plan.entries.length + plan.budgets.length === 0} onClick={() => void create()}>
          Utwórz plan ({selected} {pluralPl(selected, 'pozycja', 'pozycje', 'pozycji')}
          {plan ? `, ${plan.entries.length} ${pluralPl(plan.entries.length, 'wpis', 'wpisy', 'wpisów')}` : ''})
        </button>
      </div>
    </section>
  )
}
