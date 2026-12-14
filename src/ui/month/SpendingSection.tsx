import { formatPLN } from '../../domain/money'
import type { GroupSpending } from '../../domain/monthDashboard'

const position = (value: number, scale: number): number =>
  scale <= 0 ? 0 : Math.max(0, Math.min(100, (value / scale) * 100))

/** „Na co idzie": grupy wydatków miesiąca z paskiem i kreską „zwykle". */
export default function SpendingSection({ rows }: { rows: readonly GroupSpending[] }) {
  if (rows.length === 0) return null
  return (
    <section className="entry-section spending">
      <h3 className="section-heading">
        <span className="section-label">Na co idzie</span>
      </h3>
      <ul className="spending-list">
        {rows.map((row) => (
          <li key={row.id} className={`spending-row${row.deviation.deviates ? ' deviates' : ''}`}>
            <div className="spending-head">
              <span className="spending-name">
                {row.color && <span className="group-swatch" style={{ background: row.color }} aria-hidden="true" />}
                {row.label}
              </span>
              <span className="spending-total">{formatPLN(row.total)}</span>
            </div>
            <div className="spending-bar" aria-hidden="true">
              <div
                className="spending-fill"
                style={{ width: `${position(Math.max(0, row.total), row.scale)}%`, background: row.color ?? undefined }}
              />
              {row.usual.months > 0 && (
                <span
                  className="spending-usual"
                  style={{ left: `${position(row.usual.average, row.scale)}%` }}
                  title={`zwykle ${formatPLN(row.usual.average)}`}
                />
              )}
            </div>
            <p className="spending-note">
              zwykle {formatPLN(row.usual.average)}
              {row.deviation.deviates && (
                <>
                  {' · '}
                  <strong>o {formatPLN(row.deviation.excess)} więcej</strong>
                </>
              )}
              {row.finished.length > 0 && (
                <>
                  {' · '}
                  zakończone raty: {row.finished.length}
                </>
              )}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
