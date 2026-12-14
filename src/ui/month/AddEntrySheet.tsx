import { useState, type FormEvent } from 'react'
import type { CategoryInput, EntryInput } from '../../data'
import { parsePLN, toInputValue } from '../../domain/money'
import { inheritedMethod, SECTION_LABELS, sectionOf, type SectionId } from '../../domain/monthView'
import { nameKey } from '../../domain/names'
import type { Category, Entry, Id, Month } from '../../domain/types'
import Sheet from '../Sheet'

/** Grupy w formularzu dodawania: sekcje listy + salda. */
type GroupId = SectionId | 'tracker'

const GROUP_LABELS: Record<GroupId, string> = { ...SECTION_LABELS, tracker: 'Salda' }
const GROUPS = Object.keys(GROUP_LABELS) as GroupId[]

const groupOf = (c: Category): GroupId => (c.kind === 'tracker' ? 'tracker' : sectionOf(c))

interface Props {
  year: number
  month: Month
  categories: readonly Category[]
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
  const [group, setGroup] = useState<GroupId>('regular')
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
    if (group === 'income') return onSaveCategory({ ...base, kind: 'income', includeInBalance })
    if (group === 'tracker') return onSaveCategory({ ...base, kind: 'tracker' })
    return onSaveCategory({ ...base, kind: 'expense', group })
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
        const kind = group === 'income' ? 'income' : group === 'tracker' ? 'tracker' : 'expense'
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
              {GROUPS.map((g) => {
                const items = addable.filter((c) => groupOf(c) === g)
                return items.length === 0 ? null : (
                  <optgroup key={g} label={GROUP_LABELS[g]}>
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
              <select value={group} onChange={(e) => setGroup(e.target.value as GroupId)}>
                {GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {GROUP_LABELS[g]}
                  </option>
                ))}
              </select>
            </label>
            {group === 'income' && (
              <label className="check">
                <input type="checkbox" checked={includeInBalance} onChange={(e) => setIncludeInBalance(e.target.checked)} />
                Wlicza się do bilansu
              </label>
            )}
          </>
        )}

        <label className="field">
          <span>{mode === 'new' && group === 'tracker' ? 'Wartość' : 'Kwota'}</span>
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
