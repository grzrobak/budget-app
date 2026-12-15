import { useState, type FormEvent } from 'react'
import { formatPLN, parsePLN, toInputValue, type Grosze } from '../../domain/money'
import type { MonthSummary, PaidProgress } from '../../domain/summary'

interface Props {
  summary: MonthSummary
  progress: PaidProgress
  /** Kwota „budżet" miesiąca; `null` = brak MonthBudget. */
  budget: Grosze | null
  /** Bezpieczny zapas nadwyżki (ustawienie). */
  safetyBuffer: Grosze
  onSaveBudget: (amount: Grosze) => Promise<unknown>
}

/** Karta podsumowania miesiąca (układ z makiet): zostaje, budżet, nadwyżka, zapas, opłacone. */
export default function SummaryCard({ summary, progress, budget, safetyBuffer, onSaveBudget }: Props) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const total = progress.paid.count + progress.unpaid.count
  const percent = total === 0 ? 0 : Math.round((progress.paid.count / total) * 100)
  const parsed = parsePLN(text)
  const overBuffer = summary.nadwyzka - safetyBuffer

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
    <section className="card summary-card summary-dark" aria-label="Podsumowanie miesiąca">
      <p className="summary-main-label">Po opłaceniu wszystkiego zostaje</p>
      <p className="summary-main">{formatPLN(summary.zostaje)}</p>

      <div className="summary-tiles">
        <button type="button" className="summary-tile" onClick={startEdit} title="Zmień budżet miesiąca">
          <span>Budżet na życie</span>
          <strong>{budget === null ? 'ustaw' : formatPLN(budget)}</strong>
        </button>
        <div className="summary-tile">
          <span>Nadwyżka</span>
          <strong className={budget !== null && summary.nadwyzka < 0 ? 'negative' : undefined}>
            {budget === null ? '–' : formatPLN(summary.nadwyzka)}
          </strong>
        </div>
      </div>

      <p className="summary-buffer">
        {budget === null
          ? 'Ustaw budżet, żeby policzyć zapas.'
          : overBuffer >= 0
            ? `Bezpieczny zapas ${formatPLN(safetyBuffer)} jest. Ponad zapas zostaje ${formatPLN(overBuffer)} – możesz np. dołożyć do celu.`
            : `Brakuje ${formatPLN(-overBuffer)} do bezpiecznego zapasu ${formatPLN(safetyBuffer)}.`}
      </p>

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
        Opłacone {progress.paid.count} z {total} · do zapłaty jeszcze {formatPLN(progress.unpaid.amount)}
      </p>
    </section>
  )
}
