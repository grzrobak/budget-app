import { formatPLN } from '../../domain/money'
import type { StandingOrderSummary } from '../../domain/monthDashboard'
import type { Category, Entry } from '../../domain/types'

interface Props {
  summary: StandingOrderSummary
  onMarkAll: () => void
  onTogglePaid: (entry: Entry) => void
  onOpen: (row: { entry: Entry; category: Category }) => void
}

/** „Zlecenia stałe": jeden zwinięty wiersz z liczbą, sumą i statusem; rozwija listę. */
export default function StandingOrders({ summary, onMarkAll, onTogglePaid, onOpen }: Props) {
  if (summary.rows.length === 0) return null
  return (
    <details className="entry-section standing-orders">
      <summary className="standing-summary">
        <span className={`standing-check${summary.allPaid ? ' done' : ''}`} aria-hidden="true">
          {summary.allPaid ? '✓' : '◔'}
        </span>
        <span className="standing-title">
          Zlecenia stałe <strong>{summary.rows.length}</strong>
          <small>{summary.allPaid ? 'wszystkie przeszły' : `do opłacenia ${formatPLN(summary.unpaid)}`}</small>
        </span>
        <span className="standing-total">{formatPLN(summary.total)}</span>
        <span className="chevron" aria-hidden="true">
          ▾
        </span>
      </summary>
      <ul className="entry-list">
        {summary.rows.map(({ entry, category }) => (
          <li key={entry.id} className={`entry-row${entry.paid ? ' paid' : ''}`}>
            <label className="paid-toggle">
              <input
                type="checkbox"
                checked={entry.paid}
                onChange={() => onTogglePaid(entry)}
                aria-label={`${category.name} – zapłacone`}
              />
            </label>
            <button type="button" className="entry-main" onClick={() => onOpen({ entry, category })}>
              <span className="entry-name">{category.name}</span>
              {entry.note && <span className="entry-note">{entry.note}</span>}
            </button>
            <span className="entry-amount">{formatPLN(entry.amount)}</span>
          </li>
        ))}
      </ul>
      {!summary.allPaid && (
        <button type="button" className="bulk-button" onClick={onMarkAll}>
          Odhacz zlecenia ({summary.rows.filter((r) => !r.entry.paid).length})
        </button>
      )}
    </details>
  )
}
