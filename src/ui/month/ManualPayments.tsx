import { formatAmount, formatPLN } from '../../domain/money'
import { pluralPl } from '../../domain/monthView'
import type { PaymentRow } from '../../domain/monthDashboard'
import type { Group } from '../../domain/types'

interface Props {
  rows: readonly PaymentRow[]
  groups: readonly Group[]
  onTogglePaid: (row: PaymentRow) => void
  onOpen: (row: PaymentRow) => void
}

/** Podpis wiersza: grupa, informacje o zmiennej kwocie i odchyleniu, notatka. */
function subtitle(row: PaymentRow, groupName: string | null): string {
  const parts: string[] = []
  if (groupName) parts.push(groupName.toLocaleLowerCase('pl'))
  if (row.category.variable) {
    parts.push('zmienna')
    if (row.entry.planned !== row.entry.amount) parts.push(`plan ${formatAmount(row.entry.planned)}`)
    if (row.usual.months > 0) parts.push(`zwykle ok. ${formatAmount(row.usual.average)}`)
  }
  if (row.deviation.deviates) parts.push(`więcej niż zwykle (${formatAmount(row.usual.average)})`)
  if (row.entry.note) parts.push(row.entry.note)
  return parts.join(' · ')
}

/** „Do zapłaty ręcznie": niezapłacone wydatki bez zlecenia stałego, odhaczane jednym dotknięciem. */
export default function ManualPayments({ rows, groups, onTogglePaid, onOpen }: Props) {
  const groupName = (id: string | undefined) => groups.find((g) => g.id === id)?.name ?? null
  return (
    <section className="entry-section manual-section">
      <h3 className="section-heading">
        <span className="section-label">Do zapłaty ręcznie</span>
        <span className="section-total">
          {rows.length} {pluralPl(rows.length, 'pozycja', 'pozycje', 'pozycji')}
        </span>
      </h3>
      {rows.length === 0 ? (
        <p className="hint">Nic do zapłaty ręcznie w tym miesiącu.</p>
      ) : (
        <ul className="entry-list card-list">
          {rows.map((row) => (
            <li key={row.entry.id} className="entry-row manual-row">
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
                <span className="entry-sub">{subtitle(row, row.category.kind === 'expense' ? groupName(row.category.groupId) : null)}</span>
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
