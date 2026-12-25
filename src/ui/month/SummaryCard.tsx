import { useState, type FormEvent } from 'react'
import { formatZl, parsePLN, toInputValue, type Grosze } from '../../domain/money'
import type { MonthSummary } from '../../domain/summary'

interface Props {
  summary: MonthSummary
  /** Kwota „budżet na życie” miesiąca; `null` = nieustawiona. */
  budget: Grosze | null
  /** Bezpieczny zapas nadwyżki (ustawienie). */
  safetyBuffer: Grosze
  onSaveBudget: (amount: Grosze) => Promise<unknown>
}

/** Jedna liczba miesiąca – nadwyżka – i czy zapas jest zachowany. Składniki są zwinięte. */
export default function SummaryCard({ summary, budget, safetyBuffer, onSaveBudget }: Props) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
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
    <section aria-label="Podsumowanie miesiąca">
      <div className="month-total">
        <span>{budget === null ? 'Zostaje po opłatach' : 'Nadwyżka'}</span>
        <strong className={summary.nadwyzka < 0 ? 'negative' : undefined}>{formatZl(summary.nadwyzka)}</strong>
        <span className={budget === null ? undefined : overBuffer >= 0 ? 'positive' : 'negative'}>
          {budget === null
            ? 'Ustaw budżet na życie, żeby policzyć zapas'
            : overBuffer >= 0
              ? '✓ Zapas zachowany'
              : `Do zapasu brakuje ${formatZl(-overBuffer)}`}
        </span>
      </div>

      <details className="month-breakdown" open={budget === null || undefined}>
        <summary>Skąd ta kwota</summary>
        <dl>
          <div>
            <dt>Przychody</dt>
            <dd>{formatZl(summary.zostaje + summary.koszty)}</dd>
          </div>
          <div>
            <dt>Wydatki</dt>
            <dd>−{formatZl(summary.koszty)}</dd>
          </div>
          <div>
            <dt>Budżet na życie</dt>
            <dd>
              <button type="button" onClick={startEdit}>
                {budget === null ? 'Ustaw' : `−${formatZl(budget)}`}
              </button>
            </dd>
          </div>
        </dl>
        {editing && (
          <form className="budget-form" onSubmit={submit}>
            <label className="field">
              <span>Budżet na życie w tym miesiącu</span>
              <input
                inputMode="decimal"
                autoComplete="off"
                autoFocus
                value={text}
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
      </details>
    </section>
  )
}
