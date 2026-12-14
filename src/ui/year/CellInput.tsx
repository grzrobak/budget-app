import { useRef, useState, type KeyboardEvent } from 'react'

export type Move = 'next' | 'prev' | 'none'

interface Props {
  initial: string
  label: string
  /** Zwraca false, gdy wartość jest niepoprawna – pole zostaje otwarte. */
  onCommit: (text: string, move: Move) => boolean
  onCancel: () => void
}

/** Pole kwoty w komórce: Enter zapisuje, Tab / Shift+Tab zapisuje i przechodzi do sąsiedniego miesiąca, Esc anuluje. */
export default function CellInput({ initial, label, onCommit, onCancel }: Props) {
  const [text, setText] = useState(initial)
  const [invalid, setInvalid] = useState(false)
  // Zapobiega podwójnemu zapisowi (Enter/Tab, a potem blur przy zamknięciu pola).
  const settled = useRef(false)

  function commit(move: Move) {
    if (settled.current) return
    settled.current = true
    const ok = onCommit(text, move)
    if (!ok) {
      settled.current = false
      setInvalid(true)
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      commit('none')
    } else if (e.key === 'Tab') {
      e.preventDefault()
      commit(e.shiftKey ? 'prev' : 'next')
    } else if (e.key === 'Escape') {
      e.preventDefault()
      settled.current = true
      onCancel()
    }
  }

  return (
    <input
      className="cell-input"
      inputMode="decimal"
      autoComplete="off"
      autoFocus
      aria-label={label}
      aria-invalid={invalid}
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setText(e.target.value)
        setInvalid(false)
      }}
      onKeyDown={onKeyDown}
      onBlur={() => commit('none')}
    />
  )
}
