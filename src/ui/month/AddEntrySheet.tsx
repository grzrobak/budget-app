import { useState, type FormEvent } from 'react'
import type { CategoryInput, EntryInput } from '../../data'
import { parsePLN, toInputValue } from '../../domain/money'
import { ACCOUNTING_LABELS, ACCOUNTING_ORDER, groupIntoSections, sectionInfos } from '../../domain/groups'
import { inheritedMethod } from '../../domain/monthView'
import { nameKey } from '../../domain/names'
import type { Accounting, Category, Entry, Group, Id, Month } from '../../domain/types'
import Sheet from '../Sheet'

interface Props {
  year: number
  month: Month
  categories: readonly Category[]
  groups: readonly Group[]
  addable: readonly Category[]
  onSaveEntry: (input: EntryInput) => Promise<unknown>
  onSaveCategory: (input: CategoryInput) => Promise<Category>
  lastEntryBefore: (categoryId: Id, month: Month) => Promise<Entry | undefined>
  onClose: () => void
}

type Mode = 'existing' | 'new'

export default function AddEntrySheet({
  year,
  month,
  categories,
  groups,
  addable,
  onSaveEntry,
  onSaveCategory,
  lastEntryBefore,
  onClose,
}: Props) {
  const [mode, setMode] = useState<Mode>(addable.length > 0 ? 'existing' : 'new')
  const [categoryId, setCategoryId] = useState(addable[0]?.id ?? '')
  const [amountText, setAmountText] = useState(addable[0] ? toInputValue(addable[0].defaultAmount) : '')
  const [name, setName] = useState('')
  // Sekcja nowej pozycji: 'income', 'tracker' albo id grupy wydatków.
  const sections = sectionInfos(groups).filter((s) => s.id !== 'ungrouped')
  const [section, setSection] = useState(groups[0]?.id ?? 'income')
  const [accounting, setAccounting] = useState<Accounting>('regular')
  const kind = section === 'income' ? 'income' : section === 'tracker' ? 'tracker' : 'expense'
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

  async function createCategory(trimmed: string, amount: number): Promise<Category> {
    const base = {
      name: trimmed,
      defaultAmount: saveAsDefault ? amount : 0,
      order: Math.max(0, ...categories.map((c) => c.order)) + 1,
      archived: false,
    }
    if (kind === 'income') return onSaveCategory({ ...base, kind: 'income', includeInBalance })
    if (kind === 'tracker') return onSaveCategory({ ...base, kind: 'tracker' })
    return onSaveCategory({ ...base, kind: 'expense', accounting, groupId: section })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (amount === null) return setError('Wpisz kwotę, np. 1 234,56')
    setBusy(true)
    try {
      let id = categoryId
      let method: Entry['method'] = null
      if (mode === 'new') {
        const trimmed = name.trim()
        if (!trimmed) return setError('Podaj nazwę pozycji')
        if (categories.some((c) => c.kind === kind && nameKey(c.name) === nameKey(trimmed))) {
          return setError('Taka pozycja już istnieje – wybierz ją z listy istniejących.')
        }
        id = (await createCategory(trimmed, amount)).id
      } else {
        if (!id) return setError('Wybierz pozycję')
        // Sposób płatności dziedziczony z ostatniego wpisu tej kategorii (także z poprzedniego roku).
        method = inheritedMethod(await lastEntryBefore(id, month))
      }
      await onSaveEntry({ categoryId: id, year, month, amount, paid: false, method, note: '' })
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="Dodaj pozycję" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="segmented" role="group" aria-label="Rodzaj pozycji">
          <button
            type="button"
            aria-pressed={mode === 'existing'}
            disabled={addable.length === 0}
            onClick={() => setMode('existing')}
          >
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
              {groupIntoSections(addable, (c) => c, groups).map((g) => (
                <optgroup key={g.id} label={g.label}>
                  {g.items.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              ))}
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
              <select value={section} onChange={(e) => setSection(e.target.value)}>
                {sections.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.kind === 'expense' ? g.label : `${g.label} (${g.kind === 'income' ? 'przychód' : 'saldo'})`}
                  </option>
                ))}
              </select>
            </label>
            {kind === 'expense' && (
              <label className="field">
                <span>Rozliczenie</span>
                <select value={accounting} onChange={(e) => setAccounting(e.target.value as Accounting)}>
                  {ACCOUNTING_ORDER.map((a) => (
                    <option key={a} value={a}>
                      {ACCOUNTING_LABELS[a]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {kind === 'income' && (
              <label className="check">
                <input type="checkbox" checked={includeInBalance} onChange={(e) => setIncludeInBalance(e.target.checked)} />
                Wlicza się do bilansu
              </label>
            )}
          </>
        )}

        <label className="field">
          <span>{mode === 'new' && kind === 'tracker' ? 'Wartość' : 'Kwota'}</span>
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
