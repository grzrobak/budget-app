import { useState, type FormEvent } from 'react'
import { formatPLN, parsePLN, toInputValue } from '../../domain/money'
import { GROUP_LABELS } from '../../domain/monthView'
import { categoryNameError } from '../../domain/names'
import type { Category, ExpenseGroup } from '../../domain/types'
import Sheet from '../Sheet'

const EXPENSE_GROUPS: ExpenseGroup[] = ['regular', 'savings', 'business']
const KIND_LABEL = { income: 'Przychód', expense: 'Wydatek', tracker: 'Saldo (nie wpływa na podsumowania)' }

interface Props {
  category: Category
  categories: readonly Category[]
  onClose: () => void
  onSave: (category: Category) => Promise<void>
}

export default function EditCategorySheet({ category, categories, onClose, onSave }: Props) {
  const [name, setName] = useState(category.name)
  const [amountText, setAmountText] = useState(toInputValue(category.defaultAmount))
  const [group, setGroup] = useState<ExpenseGroup>(category.kind === 'expense' ? category.group : 'regular')
  const [included, setIncluded] = useState(category.kind === 'income' ? category.includeInBalance : true)
  const [archived, setArchived] = useState(category.archived)
  const [busy, setBusy] = useState(false)

  const amount = amountText.trim() === '' ? 0 : parsePLN(amountText)
  const nameError = categoryNameError(categories, category.kind, name, category.id)
  const invalid = amount === null || nameError !== null

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (invalid) return
    setBusy(true)
    const base = { ...category, name: name.trim().replace(/\s+/g, ' '), defaultAmount: amount, archived }
    const next: Category =
      base.kind === 'expense' ? { ...base, group } : base.kind === 'income' ? { ...base, includeInBalance: included } : base
    try {
      await onSave(next)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={category.name} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Nazwa</span>
          <input value={name} onChange={(e) => setName(e.target.value)} aria-invalid={nameError !== null} />
          {nameError && <small className="error">{nameError}</small>}
        </label>

        <p className="hint">Rodzaj: {KIND_LABEL[category.kind]}</p>

        {category.kind === 'expense' && (
          <fieldset className="choice">
            <legend>Grupa</legend>
            {EXPENSE_GROUPS.map((g) => (
              <label key={g}>
                <input type="radio" name="group" checked={group === g} onChange={() => setGroup(g)} />
                {GROUP_LABELS[g]}
              </label>
            ))}
          </fieldset>
        )}

        <label className="field">
          <span>{category.kind === 'tracker' ? 'Wartość domyślna' : 'Kwota domyślna (plan na miesiąc)'}</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            aria-invalid={amount === null}
          />
          {amount === null ? (
            <small className="error">Wpisz kwotę, np. 1 234,56</small>
          ) : (
            <small className="hint">{formatPLN(amount)}</small>
          )}
        </label>

        {category.kind === 'income' && (
          <label className="check">
            <input type="checkbox" checked={included} onChange={(e) => setIncluded(e.target.checked)} />
            Wliczaj do bilansu
          </label>
        )}

        <label className="check">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
          Zarchiwizowana (znika z list i nowych planów; wpisy z przeszłości zostają)
        </label>

        <div className="actions">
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
