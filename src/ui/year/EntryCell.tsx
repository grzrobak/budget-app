import { useRef, useState } from 'react'
import { formatAmount } from '../../domain/money'
import type { Category, Entry } from '../../domain/types'

interface Props {
  category: Category
  entry: Entry | undefined
  monthName: string
  onEdit: () => void
  /** Brak = bez znacznika „zapłacone” (pusta komórka albo saldo). */
  onTogglePaid?: () => void
}

const LONG_PRESS_MS = 500

/**
 * Komórka tabeli roku: kwota (zapłacone innym kolorem niż planowane), kropka przy notatce
 * (podgląd po najechaniu – `title`, a na dotyk – po przytrzymaniu) i znacznik „zapłacone”.
 */
export default function EntryCell({ category, entry, monthName, onEdit, onTogglePaid }: Props) {
  const [peek, setPeek] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const longPressed = useRef(false)
  const isTracker = category.kind === 'tracker'
  const paidWord = category.kind === 'income' ? 'otrzymane' : 'zapłacone'
  const note = entry?.note ?? ''

  const state = !entry ? 'empty' : isTracker ? 'tracker' : entry.paid ? 'paid' : 'planned'
  const description = entry
    ? `${category.name}, ${monthName}: ${formatAmount(entry.amount)}${isTracker ? '' : entry.paid ? `, ${paidWord}` : ', planowane'}${note ? `, notatka: ${note}` : ''}`
    : `${category.name}, ${monthName}: pusto`

  function startPress(pointerType: string) {
    longPressed.current = false
    if (pointerType === 'mouse' || !note) return
    timer.current = window.setTimeout(() => {
      longPressed.current = true
      setPeek(true)
    }, LONG_PRESS_MS)
  }

  function endPress() {
    window.clearTimeout(timer.current)
    setPeek(false)
  }

  return (
    <div className={`entry-cell ${state}`}>
      <button
        type="button"
        className="cell-button"
        aria-label={description}
        title={note || undefined}
        onPointerDown={(e) => startPress(e.pointerType)}
        onPointerUp={endPress}
        onPointerLeave={endPress}
        onPointerCancel={endPress}
        onContextMenu={(e) => {
          if (note) e.preventDefault()
        }}
        onClick={() => {
          // Przytrzymanie służyło do podejrzenia notatki – nie otwieraj edycji.
          if (longPressed.current) {
            longPressed.current = false
            return
          }
          onEdit()
        }}
      >
        {entry ? formatAmount(entry.amount) : ''}
        {note && <span className="note-dot" aria-hidden="true" />}
      </button>
      {onTogglePaid && entry && (
        <button
          type="button"
          className="paid-mark"
          aria-pressed={entry.paid}
          aria-label={`${category.name}, ${monthName} – ${paidWord}`}
          title={entry.paid ? `${paidWord} – kliknij, by cofnąć` : `oznacz jako ${paidWord}`}
          onClick={onTogglePaid}
        />
      )}
      {peek && (
        <span className="note-peek" role="tooltip">
          {note}
        </span>
      )}
    </div>
  )
}
