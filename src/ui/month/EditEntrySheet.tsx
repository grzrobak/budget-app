import { useMemo, useState, type FormEvent } from 'react'
import type { EntryInput } from '../../data'
import { goalProgress, maxGoalAmount, planShortfall, type ShortfallStrategy } from '../../domain/goals'
import { formatAmount, formatPLN, parsePLN, toInputValue, type Grosze } from '../../domain/money'
import { MONTH_NAMES, type MonthRow } from '../../domain/monthView'
import type { MonthSummary } from '../../domain/summary'
import { monthlyTotals, usualStats } from '../../domain/usual'
import { monthOrdinal } from '../../domain/yearMonth'
import {
  incomeIncluded,
  type Account,
  type Category,
  type Entry,
  type Goal,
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

/**
 * Panel edycji kwoty (bottom sheet) w układzie z makiet:
 * nagłówek Anuluj / tytuł / Zapisz, duże pole kwoty, przewijane szybkie kwoty,
 * „Zapłacone" i nadwyżka, dla celu kafelek postępu i wybór co zrobić z brakującą kwotą.
 * Wszystko istotne jest na górze – nad klawiaturą.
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
  const [note, setNote] = useState(entry.note)
  const categoryIncludes = category.kind === 'income' ? category.includeInBalance : null
  const [included, setIncluded] = useState(category.kind === 'income' ? incomeIncluded(entry, category) : true)
  const [strategy, setStrategy] = useState<ShortfallStrategy>('skip')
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

  /** Ostatnie kwoty tej pozycji (szybkie kwoty), najnowsze pierwsze i bez powtórzeń. */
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

  /** Wpisy z podstawioną bieżącą kwotą – podsumowanie i postęp celu na żywo. */
  const liveEntries = useMemo(() => {
    if (amount === null) return []
    if (entries.some((e) => e.id === entry.id)) return entries.map((e) => (e.id === entry.id ? { ...e, amount } : e))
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

  const nextEntry = useMemo(
    () =>
      entries
        .filter((e) => e.categoryId === entry.categoryId && monthOrdinal(e) > monthOrdinal(entry))
        .sort((a, b) => monthOrdinal(a) - monthOrdinal(b))[0],
    [entries, entry],
  )

  const quick = useMemo(() => {
    const candidates: { label: string; value: Grosze }[] = []
    if (goal) candidates.push({ label: 'Maks.', value: maxAmount })
    candidates.push({ label: 'Plan', value: entry.planned })
    for (const r of recentAmounts) {
      candidates.push({ label: r.monthsAgo === 1 ? 'miesiąc temu' : `${r.monthsAgo} mies. temu`, value: r.amount })
    }
    if (usual.months > 0) candidates.push({ label: 'Średnia roku', value: usual.average })
    const seen = new Set<Grosze>()
    return candidates.filter((q) => {
      if (seen.has(q.value)) return false
      seen.add(q.value)
      return true
    })
  }, [entry.planned, recentAmounts, usual, goal, maxAmount])

  const subtitle = goal
    ? `cel ${goal.year} · w planie ${formatPLN(entry.planned)}`
    : category.variable
      ? `kwota zmienna · zwykle ${usual.months > 0 ? `${formatAmount(usual.min)}–${formatAmount(usual.max)} zł` : 'brak historii'}`
      : usual.months > 0
        ? `zwykle ${formatPLN(usual.average)}`
        : `w planie ${formatPLN(entry.planned)}`

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (amount === null) return
    setBusy(true)
    try {
      const includeInBalance = categoryIncludes === null || included === categoryIncludes ? null : included
      await onSaveEntry({
        ...toInput(entry),
        amount,
        planned: entry.id ? entry.planned : amount,
        paid,
        method: entry.method,
        note: note.trim(),
        includeInBalance,
      })

      // Kwota celu mniejsza niż plan: rozdziel różnicę zgodnie z wyborem (amount przyszłych wpisów, nie planned).
      if (goal && difference > 0 && strategy !== 'skip') {
        let future = entries.filter((x) => x.categoryId === entry.categoryId && monthOrdinal(x) > monthOrdinal(entry))
        if (future.length === 0) {
          future = (await onLoadEntries(entry.year + 1)).filter((x) => x.categoryId === entry.categoryId)
        }
        const plan = planShortfall(strategy, difference, future)
        if (plan.changes.length > 0) {
          const byId = new Map(future.map((x) => [x.id, x]))
          await onSaveEntries(plan.changes.map((change) => toInput({ ...byId.get(change.id)!, amount: change.amount })))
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
      header={
        <div className="edit-header">
          <button type="button" className="link" onClick={onClose}>
            Anuluj
          </button>
          <div className="edit-title">
            <h2>{category.name}</h2>
            <small>{subtitle}</small>
          </div>
          <button type="submit" form="entry-form" className="primary dark" disabled={invalid || busy}>
            Zapisz
          </button>
        </div>
      }
    >
      <form id="entry-form" className="form entry-form" onSubmit={submit}>
        <label className="amount-row">
          <span className="amount-label">Kwota</span>
          <input
            className="amount-input-big"
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            aria-invalid={invalid}
          />
          <span className="amount-currency">zł</span>
        </label>
        {invalid && <small className="error">Wpisz kwotę, np. 1 234,56</small>}

        <div className="quick-amounts" role="group" aria-label="Szybkie kwoty">
          {quick.map((q) => (
            <button
              key={`${q.label}-${q.value}`}
              type="button"
              className="chip"
              onClick={() => setAmountText(toInputValue(q.value))}
            >
              <span>{q.label}</span>
              <strong>{formatAmount(q.value)} zł</strong>
            </button>
          ))}
        </div>

        {!isTracker && !goal && (
          <div className="paid-line">
            <label className="check">
              <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
              {category.kind === 'income' ? 'Otrzymane' : 'Zapłacone'}
            </label>
            <span className={bufferOver >= 0 ? 'positive' : 'negative'}>
              Nadwyżka {MONTH_NAMES[entry.month - 1]}: <strong>{formatPLN(liveSurplus)}</strong>
            </span>
          </div>
        )}

        {goal && progress && (
          <div className="edit-tiles">
            <div className="edit-tile">
              <span>Nadwyżka {MONTH_NAMES[entry.month - 1]}</span>
              <strong className={bufferOver >= 0 ? 'positive' : 'negative'}>{formatPLN(liveSurplus)}</strong>
              <small className={bufferOver >= 0 ? 'positive' : 'negative'}>
                {bufferOver >= 0 ? `zapas ${formatPLN(safetyBuffer)} zachowany` : `brakuje ${formatPLN(-bufferOver)} do zapasu`}
              </small>
            </div>
            <div className="edit-tile">
              <span>Cel {goal.year}</span>
              <strong>{formatPLN(progress.achieved)}</strong>
              <small>
                cel {formatPLN(goal.target)} · prognoza {formatPLN(progress.forecast)}
              </small>
            </div>
          </div>
        )}

        {goal && difference > 0 && (
          <>
            <p className="shortfall-line">
              {strategy === 'skip' ? (
                `O ${formatPLN(difference)} mniej niż w planie. Kolejne miesiące bez zmian.`
              ) : strategy === 'spread' ? (
                `Brakujące ${formatPLN(difference)}: rozłóż na kolejne wpisy`
              ) : (
                <>
                  Brakujące {formatPLN(difference)}: dołóż{' '}
              {nextEntry ? `w ${MONTH_NAMES[nextEntry.month - 1]} ${nextEntry.year}` : 'w kolejnym wpisie'}
              {nextEntry && ` (${formatPLN(nextEntry.amount + difference)})`}
                </>
              )}
            </p>
            <div className="choice-buttons" role="group" aria-label="Co zrobić z brakującą kwotą">
              <button type="button" aria-pressed={strategy === 'skip'} onClick={() => setStrategy('skip')}>
                Tylko ten miesiąc
              </button>
              <button type="button" aria-pressed={strategy === 'next'} onClick={() => setStrategy('next')}>
                {nextEntry ? MONTH_NAMES[nextEntry.month - 1] : 'Następny'}
              </button>
              <button type="button" aria-pressed={strategy === 'spread'} onClick={() => setStrategy('spread')}>
                Rozłóż
              </button>
            </div>
          </>
        )}

        {category.kind === 'income' && (
          <label className="check">
            <input type="checkbox" checked={included} onChange={(e) => setIncluded(e.target.checked)} />
            Wliczaj do bilansu
            {included !== category.includeInBalance && <small className="hint">(inaczej niż w kategorii)</small>}
          </label>
        )}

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
