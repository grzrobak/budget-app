import { useState, type FormEvent } from 'react'
import type { CategoryInput, EntryInput } from '../../data'
import { formatPLN, parsePLN, toInputValue } from '../../domain/money'
import type { MonthRow } from '../../domain/monthView'
import { incomeIncluded, type Category, type PaymentMethod } from '../../domain/types'
import Sheet from '../Sheet'

interface Props {
  row: MonthRow<Category>
  onSaveEntry: (input: EntryInput) => Promise<unknown>
  onSaveCategory: (input: CategoryInput) => Promise<unknown>
  /** Usuwa wpis z tego miesiąca (kategoria zostaje); cofnięcie obsługuje ekran. */
  onDelete: () => void
  onClose: () => void
}

export default function EditEntrySheet({ row: { entry, category }, onSaveEntry, onSaveCategory, onDelete, onClose }: Props) {
  const isTracker = category.kind === 'tracker'
  const [amountText, setAmountText] = useState(toInputValue(entry.amount))
  const [paid, setPaid] = useState(entry.paid)
  const [method, setMethod] = useState<PaymentMethod | null>(entry.method)
  const [note, setNote] = useState(entry.note)
  const categoryIncludes = category.kind === 'income' ? category.includeInBalance : null
  const [included, setIncluded] = useState(category.kind === 'income' ? incomeIncluded(entry, category) : true)
  const [busy, setBusy] = useState(false)

  const amount = parsePLN(amountText)
  const invalid = amount === null

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (amount === null) return
    setBusy(true)
    try {
      const { id: _id, updatedAt: _u, ...rest } = entry
      // Wartość równa ustawieniu kategorii = null, żeby wpis dalej szedł za kategorią.
      const includeInBalance = categoryIncludes === null || included === categoryIncludes ? null : included
      await onSaveEntry({ ...rest, amount, paid, method, note: note.trim(), includeInBalance })
      onClose()
    } finally {
      setBusy(false)
    }
  }

  async function setAsDefault() {
    if (amount === null) return
    const { updatedAt: _u, ...rest } = category
    await onSaveCategory({ ...rest, defaultAmount: amount })
  }

  return (
    <Sheet title={category.name} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Kwota</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            aria-invalid={invalid}
          />
          {invalid && <small className="error">Wpisz kwotę, np. 1 234,56</small>}
        </label>
        <div className="default-amount">
          <span>Domyślnie: {formatPLN(category.defaultAmount)}</span>
          <button type="button" disabled={invalid || amount === category.defaultAmount} onClick={setAsDefault}>
            Ustaw jako domyślną
          </button>
        </div>

        {!isTracker && (
          <>
            <label className="check">
              <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
              {category.kind === 'income' ? 'Otrzymane' : 'Zapłacone'}
            </label>

            {category.kind === 'income' && (
              <label className="check">
                <input type="checkbox" checked={included} onChange={(e) => setIncluded(e.target.checked)} />
                Wliczaj do bilansu
                {included !== category.includeInBalance && <small className="hint">(inaczej niż w kategorii)</small>}
              </label>
            )}

            <fieldset className="choice">
              <legend>Sposób</legend>
              <label>
                <input
                  type="radio"
                  name="method"
                  checked={method === 'standing_order'}
                  onChange={() => setMethod('standing_order')}
                />
                Zlecenie stałe
              </label>
              <label>
                <input type="radio" name="method" checked={method === 'manual'} onChange={() => setMethod('manual')} />
                Ręcznie
              </label>
              {method !== null && (
                <button type="button" className="link" onClick={() => setMethod(null)}>
                  wyczyść
                </button>
              )}
            </fieldset>
          </>
        )}

        <label className="field">
          <span>Notatka</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        <div className="actions">
          <button type="button" className="danger" onClick={onDelete}>
            Usuń
          </button>
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Anuluj
          </button>
          <button type="submit" className="primary" disabled={invalid || busy}>
            Zapisz
          </button>
        </div>
      </form>
    </Sheet>
  )
}
