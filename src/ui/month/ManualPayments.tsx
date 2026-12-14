import { formatPLN } from '../../domain/money'
import type { PaymentRow } from '../../domain/monthDashboard'

interface Props {
  rows: readonly PaymentRow[]
  onTogglePaid: (row: PaymentRow) => void
  onOpen: (row: PaymentRow) => void
}

/** „Do zapłaty ręcznie": niezapłacone wydatki bez zlecenia stałego, odhaczane jednym dotknięciem. */
export default function ManualPayments({ rows, onTogglePaid, onOpen }: Props) {
  return (
    <section className="entry-section manual-section">
      <h3 className="section-heading">
        <span className="section-label">Do zapłaty ręcznie</span>
        <span className="section-total">{rows.length}</span>
      </h3>
      {rows.length === 0 ? (
        <p className="hint">Nic do zapłaty ręcznie w tym miesiącu.</p>
      ) : (
        <ul className="entry-list">
          {rows.map((row) => (
            <li key={row.entry.id} className="entry-row">
              <label className="paid-toggle">
                <input
                  type="checkbox"
                  checked={false}
                  onChange={() => onTogglePaid(row)}
                  aria-label={`${row.category.name} – zapłacone`}
                />
              </label>
              <button type="button" className="entry-main" onClick={() => onOpen(row)}>
                <span className="entry-name">{row.category.name}</span>
                {row.category.variable && <span className="entry-note">≈ kwota – wpisz kwotę z rachunku</span>}
                {row.deviation.deviates && (
                  <span className="entry-note warning-text">wyższa niż zwykle o {formatPLN(row.deviation.excess)}</span>
                )}
                {row.entry.note && <span className="entry-note">{row.entry.note}</span>}
              </button>
              <button type="button" className="entry-amount" onClick={() => onOpen(row)} tabIndex={-1}>
                {row.category.variable ? '≈ ' : ''}
                {formatPLN(row.entry.amount)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
