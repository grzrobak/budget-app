import { formatPLN } from '../../domain/money'
import { MONTH_NAMES } from '../../domain/monthView'
import type { GroupSpending } from '../../domain/monthDashboard'

const position = (value: number, scale: number): number =>
  scale <= 0 ? 0 : Math.max(0, Math.min(100, (value / scale) * 100))

/** „Na co idzie": grupy wydatków miesiąca jako cienkie paski z kreską „zwykle" i opisem odchyleń. */
export default function SpendingSection({ rows, month }: { rows: readonly GroupSpending[]; month: number }) {
  if (rows.length === 0) return null
  return (
    <section className="entry-section spending">
      <h3 className="section-heading">
        <span className="section-label">Na co idzie w {MONTH_NAMES[month - 1]}</span>
        <span className="section-legend">kreska = zwykle</span>
      </h3>
      <ul className="spending-list">
        {rows.map((row) => (
          <li key={row.id} className={`spending-row${row.deviation.deviates ? ' deviates' : ''}`}>
            <div className="spending-head">
              <span className="spending-name">{row.label}</span>
              <span className="spending-total">{formatPLN(row.total)}</span>
            </div>
            <div className="spending-bar" aria-hidden="true">
              <span
                className="spending-fill"
                style={{ width: `${position(Math.max(0, row.total), row.scale)}%`, background: row.color ?? undefined }}
              />
              {row.usual.months > 0 && (
                <span className="spending-usual" style={{ left: `${position(row.usual.average, row.scale)}%` }} />
              )}
            </div>
            {row.deviation.deviates && (
              <p className="spending-note warning-text">
                Wyżej niż zwykle {formatPLN(row.deviation.excess)}
                {row.since && ` od ${MONTH_NAMES[row.since.month - 1]}`}
                {row.increase > 0 && ` · +${formatPLN(row.increase)}/mies.`}
              </p>
            )}
            {row.finished.length > 0 && (
              <p className="spending-note">
                Minęły: skończyły się raty za {row.finished.map((c) => c.name.toLocaleLowerCase('pl')).join(' i ')}
                {row.finishedFreed > 0 && ` (+${formatPLN(row.finishedFreed)}/mies.)`}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
