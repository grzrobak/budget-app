import { formatPLN, type Grosze } from '../../domain/money'
import type { YearSummary } from '../../domain/summary'

interface Props {
  summary: YearSummary
  /** Wliczane przychody roku. */
  incomeTotal: Grosze
  /** Budżety miesięcy; `null` = brak ustawionego. */
  budgets: readonly (Grosze | null)[]
  safetyBuffer: Grosze
}

/** Karty roku: przychody, wydatki, zostaje, nadwyżka (z liczbą miesięcy poniżej zapasu). */
export default function YearSummaryCards({ summary, incomeTotal, budgets, safetyBuffer }: Props) {
  const monthsBelowBuffer = summary.months.filter((m, i) => budgets[i] !== null && m.nadwyzka < safetyBuffer).length
  const cards: { label: string; value: Grosze; hint?: string; negative?: boolean }[] = [
    { label: 'Przychody', value: incomeTotal },
    { label: 'Wydatki', value: summary.total.koszty },
    { label: 'Zostaje', value: summary.total.zostaje },
    {
      label: 'Nadwyżka',
      value: summary.total.nadwyzka,
      hint: monthsBelowBuffer > 0 ? `${monthsBelowBuffer} mies. poniżej zapasu` : 'zapas zachowany',
      negative: summary.total.nadwyzka < 0,
    },
  ]
  return (
    <div className="year-cards">
      {cards.map((card) => (
        <article key={card.label} className="card year-card">
          <span className="year-card-label">{card.label}</span>
          <strong className={card.negative ? 'negative' : undefined}>{formatPLN(card.value)}</strong>
          {card.hint && <small>{card.hint}</small>}
        </article>
      ))}
    </div>
  )
}
