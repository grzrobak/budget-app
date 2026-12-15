import { formatPLN, type Grosze } from '../../domain/money'
import { pluralPl } from '../../domain/monthView'
import type { YearSummary } from '../../domain/summary'

interface Props {
  summary: YearSummary
  /** Wliczane przychody roku. */
  incomeTotal: Grosze
  /** Budżety miesięcy; `null` = brak ustawionego. */
  budgets: readonly (Grosze | null)[]
  safetyBuffer: Grosze
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']

/** Karty roku: przychody, wydatki, zostaje, nadwyżka z miesiącami poniżej zapasu. */
export default function YearSummaryCards({ summary, incomeTotal, budgets, safetyBuffer }: Props) {
  const below = summary.months.flatMap((m, i) => (budgets[i] !== null && m.nadwyzka < safetyBuffer ? [ROMAN[i]!] : []))
  const cards: { label: string; value: Grosze; hint?: string; negative?: boolean }[] = [
    { label: 'Przychody', value: incomeTotal },
    { label: 'Wydatki (z oszczędzaniem)', value: summary.total.koszty },
    { label: 'Zostaje po opłatach', value: summary.total.zostaje },
    {
      label: 'Nadwyżka po budżecie na życie',
      value: summary.total.nadwyzka,
      hint:
        below.length > 0
          ? `${below.length} ${pluralPl(below.length, 'miesiąc', 'miesiące', 'miesięcy')} poniżej zapasu ${formatPLN(safetyBuffer)} (${below.join(', ')})`
          : 'zapas zachowany',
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
