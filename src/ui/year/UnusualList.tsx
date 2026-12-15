import { formatPLN } from '../../domain/money'
import type { UnusualItem } from '../../domain/yearGrid'
import { MONTHS_SHORT } from '../months'

interface Props {
  year: number
  items: readonly UnusualItem[]
  onOpen: (item: UnusualItem) => void
}

/** „Co było nietypowe": automatyczne odchylenia z notatkami wpisów; klik otwiera panel edycji. */
export default function UnusualList({ year, items, onOpen }: Props) {
  return (
    <section className="entry-section unusual">
      <h3 className="section-heading">
        <span className="section-label">Co było nietypowe w {year}</span>
      </h3>
      {items.length === 0 ? (
        <p className="hint">Brak wydatków powyżej „zwykle".</p>
      ) : (
        <ul className="unusual-list card">
          {items.map((item) => (
            <li key={item.entry.id}>
              <button type="button" onClick={() => onOpen(item)}>
                <span className="unusual-dot" aria-hidden="true" />
                <span className="unusual-body">
                  <strong>
                    {MONTHS_SHORT[item.entry.month - 1]}: {item.category.name} {formatPLN(item.entry.amount)}
                  </strong>
                  <span>
                    {formatPLN(item.excess)} ponad zwykle ({formatPLN(item.usual)})
                    {item.entry.note && ` · notatka: ${item.entry.note}`}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
