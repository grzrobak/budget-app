import { useState, type FormEvent } from 'react'
import { formatPLN, parsePLN, toInputValue } from '../../domain/money'
import { ACCOUNTING_ORDER } from '../../domain/groups'
import { categoryNameError } from '../../domain/names'
import type { Accounting, Category, Group } from '../../domain/types'
import Sheet from '../Sheet'

const ACCOUNTING_HINTS: Record<Accounting, [string, string]> = {
  regular: ['Zwykłe', 'Koszty i Koszty bez oszczędzania'],
  savings: ['Oszczędności', 'Koszty, ale nie Koszty bez oszczędzania'],
  business: ['Działalność', 'Koszty; pomniejsza Dochód'],
}
const KIND_LABEL = { income: 'Przychód', expense: 'Wydatek', tracker: 'Saldo (nie wpływa na podsumowania)' }

interface Props {
  category: Category
  categories: readonly Category[]
  groups: readonly Group[]
  onClose: () => void
  onSave: (category: Category) => Promise<void>
}

export default function EditCategorySheet({ category, categories, groups, onClose, onSave }: Props) {
  const sortedGroups = [...groups].sort((a, b) => a.order - b.order)
  const [name, setName] = useState(category.name)
  const [amountText, setAmountText] = useState(toInputValue(category.defaultAmount))
  const [accounting, setAccounting] = useState<Accounting>(category.kind === 'expense' ? category.accounting : 'regular')
  const [groupId, setGroupId] = useState(category.kind === 'expense' ? category.groupId : (sortedGroups[0]?.id ?? ''))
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
      base.kind === 'expense' ? { ...base, accounting, groupId } : base.kind === 'income' ? { ...base, includeInBalance: included } : base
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
          <>
            <label className="field">
              <span>Grupa (prezentacja)</span>
              <select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                {!sortedGroups.some((g) => g.id === groupId) && <option value={groupId}>(brak grupy)</option>}
                {sortedGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="choice accounting-choice">
              <legend>Rozliczenie (obliczenia)</legend>
              {ACCOUNTING_ORDER.map((a) => (
                <label key={a}>
                  <input type="radio" name="accounting" checked={accounting === a} onChange={() => setAccounting(a)} />
                  {ACCOUNTING_HINTS[a][0]} <small className="hint">– {ACCOUNTING_HINTS[a][1]}</small>
                </label>
              ))}
            </fieldset>
          </>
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
