import { useState, type FormEvent } from 'react'
import type { GroupInput } from '../../data'
import { groupNameError } from '../../domain/groups'
import { pluralPl } from '../../domain/monthView'
import type { Group, Id } from '../../domain/types'
import Sheet from '../Sheet'

interface Props {
  /** `null` = nowa grupa. */
  group: Group | null
  groups: readonly Group[]
  categoryCount: number
  onClose: () => void
  onSave: (input: GroupInput) => Promise<void>
  onDelete: (id: Id, moveToGroupId: Id) => Promise<void>
}

export default function EditGroupSheet({ group, groups, categoryCount, onClose, onSave, onDelete }: Props) {
  const others = [...groups].filter((g) => g.id !== group?.id).sort((a, b) => a.order - b.order)
  const [name, setName] = useState(group?.name ?? '')
  const [color, setColor] = useState(group?.color ?? '#8a8a8a')
  const [moveTo, setMoveTo] = useState(
    (others.find((g) => g.name.toLocaleLowerCase('pl') === 'inne') ?? others[0])?.id ?? '',
  )
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const nameError = groupNameError(groups, name, group?.id)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (nameError) return
    setBusy(true)
    try {
      await onSave({
        ...(group ? { id: group.id, order: group.order } : { order: Math.max(0, ...groups.map((g) => g.order)) + 1 }),
        name: name.trim().replace(/\s+/g, ' '),
        color,
      })
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!group || !moveTo) return
    setBusy(true)
    try {
      await onDelete(group.id, moveTo)
    } finally {
      setBusy(false)
    }
  }

  const target = others.find((g) => g.id === moveTo)

  return (
    <Sheet title={group ? `Grupa „${group.name}”` : 'Nowa grupa'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Nazwa</span>
          <input value={name} onChange={(e) => setName(e.target.value)} aria-invalid={nameError !== null} autoComplete="off" />
          {nameError && name !== '' && <small className="error">{nameError}</small>}
        </label>
        <label className="field color-field">
          <span>Kolor</span>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>

        {group && others.length > 0 && (
          <fieldset className="danger-zone">
            <legend>Usuń grupę</legend>
            {categoryCount > 0 && (
              <label className="field">
                <span>
                  {categoryCount} {pluralPl(categoryCount, 'kategoria', 'kategorie', 'kategorii')} (także zarchiwizowane)
                  przenieś do:
                </span>
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                  {others.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!confirming ? (
              <button type="button" className="danger" onClick={() => setConfirming(true)} disabled={busy}>
                Usuń grupę…
              </button>
            ) : (
              <div className="confirm-panel">
                <p>
                  Usunąć grupę „{group.name}”?
                  {categoryCount > 0 && target && ` Kategorie trafią do grupy „${target.name}”.`}
                </p>
                <div className="confirm-actions">
                  <button type="button" onClick={() => setConfirming(false)}>
                    Anuluj
                  </button>
                  <button type="button" className="danger" onClick={() => void remove()} disabled={busy}>
                    Usuń
                  </button>
                </div>
              </div>
            )}
          </fieldset>
        )}

        <div className="actions">
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Anuluj
          </button>
          <button type="submit" className="primary" disabled={nameError !== null || busy}>
            Zapisz
          </button>
        </div>
      </form>
    </Sheet>
  )
}
