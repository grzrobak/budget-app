import { formatZl } from '../../domain/money'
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
    <details className="entry-section unusual">
      <summary>
        Nietypowe koszty w {year} ({items.length})
      </summary>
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
                    {MONTHS_SHORT[item.entry.month - 1]}: {item.category.name} {formatZl(item.entry.amount)}
                  </strong>
                  <span>
                    {formatZl(item.excess)} ponad zwykle ({formatZl(item.usual)})
                    {item.entry.note && ` · notatka: ${item.entry.note}`}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}
