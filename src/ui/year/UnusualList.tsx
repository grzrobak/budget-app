import { formatPLN } from '../../domain/money'
import type { UnusualItem } from '../../domain/yearGrid'
import { MONTHS_SHORT } from '../months'

interface Props {
  items: readonly UnusualItem[]
  onOpen: (item: UnusualItem) => void
}

/** „Co było nietypowe": automatyczne odchylenia z notatkami wpisów; klik otwiera panel edycji. */
export default function UnusualList({ items, onOpen }: Props) {
  return (
    <section className="entry-section unusual">
      <h3 className="section-heading">
        <span className="section-label">Co było nietypowe</span>
        <span className="section-total">{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="hint">Brak wydatków powyżej „zwykle".</p>
      ) : (
        <ul className="unusual-list">
          {items.map((item) => (
            <li key={item.entry.id}>
              <button type="button" onClick={() => onOpen(item)}>
                <span className="unusual-month">{MONTHS_SHORT[item.entry.month - 1]}</span>
                <span className="unusual-name">{item.category.name}</span>
                <span className="unusual-amount">{formatPLN(item.entry.amount)}</span>
                <span className="unusual-excess">+{formatPLN(item.excess)} ponad zwykle ({formatPLN(item.usual)})</span>
                {item.entry.note && <span className="unusual-note">{item.entry.note}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
