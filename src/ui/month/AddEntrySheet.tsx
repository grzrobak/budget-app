import { useState, type FormEvent } from 'react'
import type { CategoryInput, EntryInput } from '../../data'
import { parsePLN, toInputValue } from '../../domain/money'
import { nameKey } from '../../domain/names'
import { SECTION_LABELS, sectionOf, type BudgetCategory, type SectionId } from '../../domain/monthView'
import type { Category, Month } from '../../domain/types'
import Sheet from '../Sheet'

interface Props {
  year: number
  month: Month
  categories: readonly Category[]
  addable: readonly BudgetCategory[]
  onSaveEntry: (input: EntryInput) => Promise<unknown>
  onSaveCategory: (input: CategoryInput) => Promise<Category>
  onClose: () => void
}

type Mode = 'existing' | 'new'

export default function AddEntrySheet({ year, month, categories, addable, onSaveEntry, onSaveCategory, onClose }: Props) {
  const [mode, setMode] = useState<Mode>(addable.length > 0 ? 'existing' : 'new')
  const [categoryId, setCategoryId] = useState(addable[0]?.id ?? '')
  const [amountText, setAmountText] = useState(addable[0] ? toInputValue(addable[0].defaultAmount) : '')
  const [name, setName] = useState('')
  const [section, setSection] = useState<SectionId>('regular')
  const [includeInBalance, setIncludeInBalance] = useState(true)
  const [saveAsDefault, setSaveAsDefault] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const amount = parsePLN(amountText)

  function pickCategory(id: string) {
    setCategoryId(id)
    const c = addable.find((x) => x.id === id)
    if (c) setAmountText(toInputValue(c.defaultAmount))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (amount === null) return setError('Wpisz kwotę, np. 1 234,56')
    setBusy(true)
    try {
      let id = categoryId
      if (mode === 'new') {
        const trimmed = name.trim()
        if (!trimmed) return setError('Podaj nazwę pozycji')
        const kind = section === 'income' ? 'income' : 'expense'
        if (categories.some((c) => c.kind === kind && nameKey(c.name) === nameKey(trimmed))) {
          return setError('Taka pozycja już istnieje – wybierz ją z listy istniejących.')
        }
        const base = {
          name: trimmed,
          defaultAmount: saveAsDefault ? amount : 0,
          order: Math.max(0, ...categories.map((c) => c.order)) + 1,
          archived: false,
        }
        const created = await onSaveCategory(
          section === 'income'
            ? { ...base, kind: 'income', includeInBalance }
            : { ...base, kind: 'expense', group: section },
        )
        id = created.id
      }
      if (!id) return setError('Wybierz pozycję')
      await onSaveEntry({ categoryId: id, year, month, amount, paid: false, method: null, note: '' })
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="Dodaj pozycję" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="segmented" role="group" aria-label="Rodzaj pozycji">
          <button type="button" aria-pressed={mode === 'existing'} disabled={addable.length === 0} onClick={() => setMode('existing')}>
            Istniejąca
          </button>
          <button type="button" aria-pressed={mode === 'new'} onClick={() => setMode('new')}>
            Nowa
          </button>
        </div>

        {mode === 'existing' ? (
          <label className="field">
            <span>Pozycja</span>
            <select value={categoryId} onChange={(e) => pickCategory(e.target.value)}>
              {(Object.keys(SECTION_LABELS) as SectionId[]).map((s) => {
                const items = addable.filter((c) => sectionOf(c) === s)
                return items.length === 0 ? null : (
                  <optgroup key={s} label={SECTION_LABELS[s]}>
                    {items.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                )
              })}
            </select>
          </label>
        ) : (
          <>
            <label className="field">
              <span>Nazwa</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
            </label>
            <label className="field">
              <span>Grupa</span>
              <select value={section} onChange={(e) => setSection(e.target.value as SectionId)}>
                {(Object.keys(SECTION_LABELS) as SectionId[]).map((s) => (
                  <option key={s} value={s}>
                    {SECTION_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            {section === 'income' && (
              <label className="check">
                <input type="checkbox" checked={includeInBalance} onChange={(e) => setIncludeInBalance(e.target.checked)} />
                Wlicza się do bilansu
              </label>
            )}
          </>
        )}

        <label className="field">
          <span>Kwota</span>
          <input inputMode="decimal" autoComplete="off" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
        </label>
        {mode === 'new' && (
          <label className="check">
            <input type="checkbox" checked={saveAsDefault} onChange={(e) => setSaveAsDefault(e.target.checked)} />
            Ustaw jako kwotę domyślną
          </label>
        )}

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Anuluj
          </button>
          <button type="submit" className="primary" disabled={busy}>
            Dodaj
          </button>
        </div>
      </form>
    </Sheet>
  )
}
