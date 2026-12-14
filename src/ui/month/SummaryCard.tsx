import { useState, type FormEvent } from 'react'
import { formatPLN, parsePLN, toInputValue, type Grosze } from '../../domain/money'
import type { MonthSummary, PaidProgress } from '../../domain/summary'

interface Props {
  summary: MonthSummary
  progress: PaidProgress
  /** Kwota „budżet” miesiąca; `null` = brak MonthBudget. */
  budget: Grosze | null
  onSaveBudget: (amount: Grosze) => Promise<unknown>
}

export default function SummaryCard({ summary, progress, budget, onSaveBudget }: Props) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const total = progress.paid.count + progress.unpaid.count
  const percent = total === 0 ? 0 : Math.round((progress.paid.count / total) * 100)
  const parsed = parsePLN(text)

  function startEdit() {
    setText(budget === null ? '' : toInputValue(budget))
    setEditing(true)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (parsed === null) return
    await onSaveBudget(parsed)
    setEditing(false)
  }

  return (
    <section className="card summary-card" aria-label="Podsumowanie miesiąca">
      <dl className="stats">
        <div>
          <dt>Zostaje</dt>
          <dd>{formatPLN(summary.zostaje)}</dd>
        </div>
        <div>
          <dt>Budżet</dt>
          <dd>
            {!editing && (
              <button type="button" className="inline-edit" onClick={startEdit} aria-label="Zmień budżet miesiąca">
                {budget === null ? 'brak' : formatPLN(budget)}
              </button>
            )}
          </dd>
        </div>
        <div>
          <dt>Nadwyżka</dt>
          <dd className={budget !== null && summary.nadwyzka < 0 ? 'negative' : undefined}>
            {budget === null ? '–' : formatPLN(summary.nadwyzka)}
          </dd>
        </div>
      </dl>
      {editing && (
        <form className="budget-form" onSubmit={submit}>
          <label className="field">
            <span>Budżet na życie</span>
            <input
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              value={text}
              placeholder="np. 5000"
              onChange={(e) => setText(e.target.value)}
              aria-invalid={text !== '' && parsed === null}
            />
          </label>
          <button type="button" onClick={() => setEditing(false)}>
            Anuluj
          </button>
          <button type="submit" className="primary" disabled={parsed === null}>
            Zapisz
          </button>
        </form>
      )}
      <div
        className="progress"
        role="progressbar"
        aria-label="Zapłacone wydatki"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={progress.paid.count}
      >
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>
      <p className="progress-label">
        Zapłacone {progress.paid.count} z {total} · {formatPLN(progress.paid.amount)} z{' '}
        {formatPLN(progress.paid.amount + progress.unpaid.amount)}
      </p>
    </section>
  )
}
