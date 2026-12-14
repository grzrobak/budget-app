import { formatPLN } from '../../domain/money'
import type { MonthRow } from '../../domain/monthView'
import type { Category } from '../../domain/types'

export function StandingOrderIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="16" height="16" role="img" aria-label="zlecenie stałe">
      <title>zlecenie stałe</title>
      <path
        d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

interface Props {
  row: MonthRow<Category>
  /** Brak = wiersz bez checkboxa (salda). */
  onTogglePaid?: () => void
  onOpen: () => void
}

export const paidLabel = (category: Category) => (category.kind === 'income' ? 'otrzymane' : 'zapłacone')

export default function EntryRow({ row: { entry, category }, onTogglePaid, onOpen }: Props) {
  return (
    <li className={`entry-row${entry.paid && onTogglePaid ? ' paid' : ''}${onTogglePaid ? '' : ' no-check'}`}>
      {onTogglePaid && (
        <label className="paid-toggle">
          <input
            type="checkbox"
            checked={entry.paid}
            onChange={onTogglePaid}
            aria-label={`${category.name} – ${paidLabel(category)}`}
          />
        </label>
      )}
      <button type="button" className="entry-main" onClick={onOpen}>
        <span className="entry-name">
          {category.name}
          {entry.method === 'standing_order' && <StandingOrderIcon />}
        </span>
        {entry.note && <span className="entry-note">{entry.note}</span>}
      </button>
      <button type="button" className="entry-amount" onClick={onOpen} tabIndex={-1}>
        {formatPLN(entry.amount)}
      </button>
    </li>
  )
}
