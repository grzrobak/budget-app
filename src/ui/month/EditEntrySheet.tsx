import { useMemo, useState, type FormEvent } from 'react'
import type { EntryInput } from '../../data'
import { goalProgress, maxGoalAmount, planShortfall, type ShortfallStrategy } from '../../domain/goals'
import { formatAmount, formatPLN, parsePLN, toInputValue, type Grosze } from '../../domain/money'
import type { MonthRow } from '../../domain/monthView'
import type { MonthSummary } from '../../domain/summary'
import { monthlyTotals, usualStats } from '../../domain/usual'
import { monthOrdinal } from '../../domain/yearMonth'
import {
  incomeIncluded,
  type Account,
  type Category,
  type Entry,
  type Goal,
  type PaymentMethod,
  type Snapshot,
  type Withdrawal,
} from '../../domain/types'
import Sheet from '../Sheet'

interface Props {
  row: MonthRow<Category>
  /** Wpisy roku bieżącego (cel i podsumowanie na żywo). */
  entries: readonly Entry[]
  /** Wpisy poprzedniego roku („zwykle", szybkie kwoty). */
  history: readonly Entry[]
  goals: readonly Goal[]
  accounts: readonly Account[]
  snapshots: readonly Snapshot[]
  withdrawals: readonly Withdrawal[]
  safetyBuffer: Grosze
  summary: MonthSummary
  onSaveEntry: (input: EntryInput) => Promise<unknown>
  onSaveEntries: (inputs: EntryInput[]) => Promise<unknown>
  /** Wczytuje wpisy roku (przy rozkładaniu różnicy celu poza bieżący rok). */
  onLoadEntries: (year: number) => Promise<Entry[]>
  /** Brak = panel nowej komórki (bez przycisku usuwania). */
  onDelete?: () => void
  onClose: () => void
}

/** Rekord → dane do zapisu (bez metadanych, które ustawia repozytorium). */
const toInput = ({ id: _id, updatedAt: _u, deletedAt: _d, ...rest }: Entry): EntryInput => rest

const percent = (value: Grosze, target: Grosze): number =>
  target <= 0 ? 0 : Math.max(0, Math.min(100, Math.round((value / target) * 100)))

/**
 * Panel edycji kwoty (bottom sheet). Działa z otwartą klawiaturą: „Anuluj" i „Zapisz" są w nagłówku,
 * szybkie kwoty w jednym przewijanym rzędzie, a skutek zmiany widać na żywo.
 */
export default function EditEntrySheet({
  row: { entry, category },
  entries,
  history,
  goals,
  accounts,
  snapshots,
  withdrawals,
  safetyBuffer,
  summary,
  onSaveEntry,
  onSaveEntries,
  onLoadEntries,
  onDelete,
  onClose,
}: Props) {
  const isTracker = category.kind === 'tracker'
  const [amountText, setAmountText] = useState(toInputValue(entry.amount))
  const [paid, setPaid] = useState(entry.paid)
  const [method, setMethod] = useState<PaymentMethod | null>(entry.method)
  const [note, setNote] = useState(entry.note)
  const categoryIncludes = category.kind === 'income' ? category.includeInBalance : null
  const [included, setIncluded] = useState(category.kind === 'income' ? incomeIncluded(entry, category) : true)
  const [strategy, setStrategy] = useState<ShortfallStrategy>('next')
  const [busy, setBusy] = useState(false)

  const amount = parsePLN(amountText)
  const invalid = amount === null

  const allEntries = useMemo(() => [...history, ...entries], [history, entries])

  /** „Zwykle" pozycji z 12 miesięcy przed tym wpisem. */
  const usual = useMemo(
    () =>
      usualStats(
        monthlyTotals(
          allEntries.filter((e) => e.categoryId === category.id),
          { year: entry.year, month: entry.month },
        ),
      ),
    [allEntries, category.id, entry.year, entry.month],
  )

  /** Ostatnie kwoty tej pozycji (do szybkich kwot), najnowsze pierwsze i bez powtórzeń. */
  const recentAmounts = useMemo(() => {
    const before = allEntries
      .filter((e) => e.categoryId === category.id && monthOrdinal(e) < monthOrdinal(entry))
      .sort((a, b) => monthOrdinal(b) - monthOrdinal(a))
    const seen = new Set<Grosze>()
    const result: { monthsAgo: number; amount: Grosze }[] = []
    for (const e of before) {
      if (seen.has(e.amount)) continue
      seen.add(e.amount)
      result.push({ monthsAgo: monthOrdinal(entry) - monthOrdinal(e), amount: e.amount })
      if (result.length === 3) break
    }
    return result
  }, [allEntries, category.id, entry])

  const goal = goals.find((g) => g.categoryId === category.id && g.year === entry.year)
  const account = goal?.accountId ? accounts.find((a) => a.id === goal.accountId) : undefined

  /** Wpisy z podstawioną bieżącą kwotą – do podsumowania i postępu celu na żywo. */
  const liveEntries = useMemo(() => {
    if (amount === null) return []
    if (entries.some((e) => e.id === entry.id)) {
      return entries.map((e) => (e.id === entry.id ? { ...e, amount } : e))
    }
    // Nowa komórka – jeszcze nie ma wpisu na liście.
    return [...entries, { ...entry, amount }]
  }, [entries, entry, amount])

  const liveSurplus = amount === null ? summary.nadwyzka : summary.nadwyzka - (amount - entry.amount)
  const bufferOver = liveSurplus - safetyBuffer

  const progress = useMemo(() => {
    if (!goal || amount === null) return null
    return goalProgress(goal, {
      asOf: { year: entry.year, month: entry.month },
      entries: liveEntries,
      account,
      accountData: { entries: liveEntries, snapshots, withdrawals },
    })
  }, [goal, amount, entry.year, entry.month, liveEntries, account, snapshots, withdrawals])

  /** Maksymalna kwota celu przy zachowanym zapasie (nadwyżka bez tego wpisu). */
  const maxAmount = maxGoalAmount(summary.nadwyzka + entry.amount, safetyBuffer)
  const difference = goal && amount !== null ? entry.planned - amount : 0

  const quick = useMemo(() => {
    const candidates: { label: string; value: Grosze }[] = [{ label: 'Plan', value: entry.planned }]
    for (const r of recentAmounts) {
      candidates.push({ label: r.monthsAgo === 1 ? 'miesiąc temu' : `${r.monthsAgo} mies. temu`, value: r.amount })
    }
    if (usual.months > 0) candidates.push({ label: 'Średnia', value: usual.average })
    if (goal) candidates.push({ label: 'Maks.', value: maxAmount })
    const seen = new Set<Grosze>()
    return candidates.filter((q) => {
      if (seen.has(q.value)) return false
      seen.add(q.value)
      return true
    })
  }, [entry.planned, recentAmounts, usual, goal, maxAmount])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (amount === null) return
    setBusy(true)
    try {
      const includeInBalance =
        categoryIncludes === null || included === categoryIncludes ? null : included
      await onSaveEntry({
        ...toInput(entry),
        amount,
        planned: entry.id ? entry.planned : amount,
        paid,
        method,
        note: note.trim(),
        includeInBalance,
      })

      // Kwota celu mniejsza niż plan: rozdziel różnicę zgodnie z wyborem (amount przyszłych wpisów, nie planned).
      if (goal && difference > 0 && strategy !== 'skip') {
        let future = entries.filter(
          (x) => x.categoryId === entry.categoryId && monthOrdinal(x) > monthOrdinal(entry),
        )
        if (future.length === 0) {
          future = (await onLoadEntries(entry.year + 1)).filter((x) => x.categoryId === entry.categoryId)
        }
        const plan = planShortfall(strategy, difference, future)
        if (plan.changes.length > 0) {
          const byId = new Map(future.map((x) => [x.id, x]))
          await onSaveEntries(
            plan.changes.map((change) => toInput({ ...byId.get(change.id)!, amount: change.amount })),
          )
        }
      }
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={category.name}
      onClose={onClose}
      actions={
        <>
          <button type="button" onClick={onClose}>
            Anuluj
          </button>
          <button type="submit" form="entry-form" className="primary" disabled={invalid || busy}>
            Zapisz
          </button>
        </>
      }
    >
      <form id="entry-form" className="form entry-form" onSubmit={submit}>
        <label className="field">
          <span>Kwota</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            aria-invalid={invalid}
          />
          {invalid ? (
            <small className="error">Wpisz kwotę, np. 1 234,56</small>
          ) : (
            category.variable && <small className="hint">≈ kwota zmienna – wpisz kwotę z rachunku</small>
          )}
        </label>

        <div className="quick-amounts" role="group" aria-label="Szybkie kwoty">
          {quick.map((q) => (
            <button
              key={`${q.label}-${q.value}`}
              type="button"
              className="chip"
              onClick={() => setAmountText(toInputValue(q.value))}
            >
              <small>{q.label}</small> {formatAmount(q.value)}
            </button>
          ))}
        </div>

        {!isTracker && (
          <>
            <label className="check">
              <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
              {category.kind === 'income' ? 'Otrzymane' : 'Zapłacone'}
            </label>

            {category.kind === 'income' && (
              <label className="check">
                <input type="checkbox" checked={included} onChange={(e) => setIncluded(e.target.checked)} />
                Wliczaj do bilansu
                {included !== category.includeInBalance && <small className="hint">(inaczej niż w kategorii)</small>}
              </label>
            )}

            <fieldset className="choice method-choice">
              <legend>Sposób</legend>
              <label>
                <input
                  type="radio"
                  name="method"
                  checked={method === 'standing_order'}
                  onChange={() => setMethod('standing_order')}
                />
                Zlecenie stałe
              </label>
              <label>
                <input type="radio" name="method" checked={method === 'manual'} onChange={() => setMethod('manual')} />
                Ręcznie
              </label>
              {method !== null && (
                <button type="button" className="link" onClick={() => setMethod(null)}>
                  wyczyść
                </button>
              )}
            </fieldset>
          </>
        )}

        {goal && progress && (
          <section className="goal-tile" aria-label="Cel roku">
            <div className="goal-tile-head">
              <strong>Cel {goal.year}</strong>
              <span>{formatPLN(goal.target)}</span>
            </div>
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(progress.achieved, goal.target)}>
              <div className="progress-fill" style={{ width: `${percent(progress.achieved, goal.target)}%` }} />
            </div>
            <p className="progress-label">
              Zrobione {formatPLN(progress.achieved)} · prognoza {formatPLN(progress.forecast)}
              {progress.reached && ' ✓'}
            </p>
          </section>
        )}

        {goal && difference > 0 && (
          <fieldset className="choice goal-shortfall">
            <legend>Brakuje {formatPLN(difference)} do planu celu</legend>
            <label>
              <input type="radio" checked={strategy === 'next'} onChange={() => setStrategy('next')} />
              Dołóż w następnym miesiącu
            </label>
            <label>
              <input type="radio" checked={strategy === 'spread'} onChange={() => setStrategy('spread')} />
              Rozłóż na resztę roku
            </label>
            <label>
              <input type="radio" checked={strategy === 'skip'} onChange={() => setStrategy('skip')} />
              Odpuść
            </label>
          </fieldset>
        )}

        <div className="live-effect" aria-live="polite">
          <p>
            Nadwyżka po zmianie: <strong>{formatPLN(liveSurplus)}</strong>
          </p>
          <p className={bufferOver >= 0 ? 'positive' : 'negative'}>
            {bufferOver >= 0
              ? `zapas zachowany, ponad zapas ${formatPLN(bufferOver)}`
              : `brakuje ${formatPLN(-bufferOver)} do zapasu`}
          </p>
        </div>

        <label className="field">
          <span>Notatka</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        {onDelete && (
          <button type="button" className="link danger" onClick={onDelete}>
            Usuń wpis
          </button>
        )}
      </form>
    </Sheet>
  )
}
