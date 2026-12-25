import { useState, type FormEvent } from 'react'
import { formatZl, parsePLN, toInputValue, type Grosze } from '../../domain/money'
import type { Category, Entry } from '../../domain/types'

interface Props {
  entry: Entry
  category: Category
  /** Dodatkowy podpis pod nazwą, np. grupa albo „więcej niż zwykle”. */
  hint?: string
  editing: boolean
  onEdit: () => void
  onCancel: () => void
  onSave: (amount: Grosze) => void
  onTogglePaid: () => void
  /** Panel ze szczegółami: notatka, sposób płatności, usuwanie. */
  onDetails: () => void
}

export const paidWord = (category: Category) => (category.kind === 'income' ? 'wpłynęło' : 'zapłacone')

/**
 * Wiersz pozycji. Zapłacone odróżnia się trzema rzeczami naraz: pełnym zielonym kółkiem z ptaszkiem,
 * zielonym tłem wiersza i podpisem „zapłacone”. Dotknięcie kwoty zmienia ją w miejscu.
 */
export default function EntryItem({
  entry,
  category,
  hint,
  editing,
  onEdit,
  onCancel,
  onSave,
  onTogglePaid,
  onDetails,
}: Props) {
  if (editing) return <AmountEditor entry={entry} name={category.name} onSave={onSave} onCancel={onCancel} />
  const notes = [hint, entry.note].filter(Boolean).join(' · ')
  return (
    <li className={`item${entry.paid ? ' paid' : ''}`}>
      <label className="paid-toggle">
        <input
          type="checkbox"
          className="paid-check"
          checked={entry.paid}
          onChange={onTogglePaid}
          aria-label={`${category.name} – ${paidWord(category)}`}
        />
      </label>
      <button type="button" className="item-name" onClick={onDetails}>
        <span>{category.name}</span>
        {(entry.paid || notes) && (
          <small>
            {entry.paid && <b>{paidWord(category)}</b>}
            {entry.paid && notes && ' · '}
            {notes}
          </small>
        )}
      </button>
      <button type="button" className="item-amount" onClick={onEdit} aria-label={`${category.name}: ${formatZl(entry.amount)}, zmień kwotę`}>
        {category.variable && !entry.paid ? '≈ ' : ''}
        {formatZl(entry.amount)}
      </button>
    </li>
  )
}

function AmountEditor({
  entry,
  name,
  onSave,
  onCancel,
}: {
  entry: Entry
  name: string
  onSave: (amount: Grosze) => void
  onCancel: () => void
}) {
  const [text, setText] = useState(toInputValue(entry.amount).replace(/,00$/, ''))
  const [invalid, setInvalid] = useState(false)
  const errorId = `amount-error-${entry.id}`

  function submit(e: FormEvent) {
    e.preventDefault()
    const amount = parsePLN(text)
    if (amount === null) setInvalid(true)
    else onSave(amount)
  }

  return (
    <li className="item-edit">
      <form onSubmit={submit}>
        <label htmlFor={`amount-${entry.id}`}>{name}</label>
        <div>
          <input
            id={`amount-${entry.id}`}
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            value={text}
            onFocus={(e) => {
              e.target.select()
              // Wiersz ma być widoczny nad klawiaturą i dolną nawigacją.
              e.target.scrollIntoView({ block: 'center' })
            }}
            onChange={(e) => {
              setText(e.target.value)
              setInvalid(false)
            }}
            onKeyDown={(e) => e.key === 'Escape' && onCancel()}
            aria-invalid={invalid}
            aria-describedby={errorId}
          />
          <button type="submit" className="primary">
            Zapisz
          </button>
          <button type="button" onClick={onCancel}>
            Anuluj
          </button>
        </div>
        <small id={errorId} className="error" aria-live="polite">
          {invalid && 'Wpisz kwotę, np. 250 albo 249,99'}
        </small>
      </form>
    </li>
  )
}
