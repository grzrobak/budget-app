import { formatZl, type Grosze } from '../../domain/money'
import { MONTH_NAMES } from '../../domain/monthView'
import type { Month } from '../../domain/types'

interface Props {
  year: number
  /** Nadwyżka miesięcy; `null` = brak ustawionego budżetu na życie. */
  surplus: readonly (Grosze | null)[]
  total: Grosze
  safetyBuffer: Grosze
  /** Bieżący miesiąc, jeśli oglądamy bieżący rok. */
  currentMonth: Month | null
  onOpen: (month: Month) => void
}

/** Rok na telefonie: 12 wierszy z nadwyżką; dotknięcie otwiera miesiąc. */
export default function YearMonthList({ year, surplus, total, safetyBuffer, currentMonth, onOpen }: Props) {
  const scale = Math.max(1, ...surplus.map((v) => Math.abs(v ?? 0)))
  return (
    <>
      <div className="month-total">
        <span>Nadwyżka w całym {year}</span>
        <strong className={total < 0 ? 'negative' : undefined}>{formatZl(total)}</strong>
      </div>
      <ul className="year-months">
        {surplus.map((value, i) => {
          const missing = value === null ? 0 : Math.max(0, safetyBuffer - value)
          return (
            <li key={i}>
              <button
                type="button"
                className={i + 1 === currentMonth ? 'current' : undefined}
                aria-current={i + 1 === currentMonth ? 'date' : undefined}
                onClick={() => onOpen(i + 1)}
              >
                <span className="year-month-name">{MONTH_NAMES[i]}</span>
                <span className="year-month-bar" aria-hidden="true">
                  {value !== null && value !== 0 && (
                    <span
                      className={missing > 0 ? 'low' : undefined}
                      style={{ width: `${Math.max(3, (Math.abs(value) / scale) * 100)}%` }}
                    />
                  )}
                </span>
                <span className={`year-month-value${value !== null && value < 0 ? ' negative' : ''}`}>
                  {value === null ? 'brak budżetu' : formatZl(value)}
                </span>
                {missing > 0 && <small>do zapasu brakuje {formatZl(missing)}</small>}
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}
