import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { EntryInput } from '../../data'
import {
  addableCategories,
  monthSections,
  MONTH_NAMES,
  pluralPl,
  shiftMonth,
  standingOrdersToMark,
  togglePaid,
  trackerRows,
  undoableEntries,
  type MonthRow,
} from '../../domain/monthView'
import { formatPLN } from '../../domain/money'
import { monthSummary, paidProgress } from '../../domain/summary'
import type { Category, Entry, Month } from '../../domain/types'
import Toast, { type ToastData } from '../Toast'
import AddEntrySheet from './AddEntrySheet'
import EditEntrySheet from './EditEntrySheet'
import EntryRow from './EntryRow'
import SummaryCard from './SummaryCard'
import BackupReminder from './BackupReminder'
import { useYearData } from './useYearData'

const toInput = ({ id: _id, updatedAt: _u, ...rest }: Entry): EntryInput => rest

export default function MonthScreen() {
  const now = new Date()
  const [{ year, month }, setYm] = useState<{ year: number; month: Month }>({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
  })
  const { data, error, saveEntry, saveEntries, deleteEntry, restoreEntry, saveCategory, saveBudget, lastEntryBefore } =
    useYearData(year)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [toast, setToast] = useState<ToastData | null>(null)
  // Najnowsze wpisy – „Cofnij” sprawdza, czy coś zmieniło się od operacji zbiorczej.
  const entriesRef = useRef<Entry[]>([])
  useEffect(() => {
    entriesRef.current = data?.entries ?? []
  }, [data])

  const showToast = (message: string, onUndo?: () => void) => setToast({ id: Date.now(), message, onUndo })
  const dismissToast = useCallback(() => setToast(null), [])

  const view = useMemo(() => {
    if (!data) return null
    const monthEntries = data.entries.filter((e) => e.month === month)
    const budget = data.budgets.find((b) => b.month === month)?.amount ?? null
    return {
      sections: monthSections(data.entries, data.categories, data.groups, year, month),
      trackers: trackerRows(data.entries, data.categories, year, month),
      summary: monthSummary(monthEntries, data.categories, budget ?? 0),
      progress: paidProgress(monthEntries, data.categories),
      budget,
      addable: addableCategories(data.categories, data.entries, year, month),
      standingOrders: standingOrdersToMark(data.entries, data.categories, year, month),
    }
  }, [data, year, month])

  const allRows: MonthRow<Category>[] = view ? [...view.sections.flatMap((s) => s.rows), ...view.trackers] : []
  const editing = allRows.find((r) => r.entry.id === editingId)

  const go = (delta: number) => {
    setEditingId(null)
    setYm(shiftMonth(year, month, delta))
  }

  const toggle = ({ entry }: MonthRow) => void saveEntry({ ...toInput(entry), ...togglePaid(entry) })

  async function remove({ entry, category }: MonthRow<Category>) {
    setEditingId(null)
    await deleteEntry(entry.id)
    showToast(`Usunięto „${category.name}”`, () => void restoreEntry(entry))
  }

  async function markStandingOrders() {
    if (!view) return
    const before = view.standingOrders
    const after = await saveEntries(before.map((e) => ({ ...toInput(e), paid: true })))
    const n = before.length
    showToast(`Odhaczono ${n} ${pluralPl(n, 'zlecenie', 'zlecenia', 'zleceń')}`, () => void undoMark(before, after))
  }

  async function undoMark(before: Entry[], after: Entry[]) {
    const { restore, skipped } = undoableEntries(before, after, entriesRef.current)
    if (restore.length > 0) await saveEntries(restore.map(toInput))
    if (skipped > 0) {
      showToast(
        `Cofnięto ${restore.length}, pominięto ${skipped} ${pluralPl(skipped, 'wpis zmieniony', 'wpisy zmienione', 'wpisów zmienionych')} w międzyczasie`,
      )
    }
  }

  return (
    <section className="month">
      <nav className="month-switcher" aria-label="Wybór miesiąca">
        <button type="button" onClick={() => go(-1)} aria-label="Poprzedni miesiąc">
          ←
        </button>
        <h2>
          {MONTH_NAMES[month - 1]} {year}
        </h2>
        <button type="button" onClick={() => go(1)} aria-label="Następny miesiąc">
          →
        </button>
      </nav>

      {error && (
        <p role="alert" className="error">
          Błąd: {error}
        </p>
      )}
      {!view && !error && <p>Wczytywanie…</p>}

      {view && (
        <>
          <BackupReminder hasData={data!.categories.length > 0} />
          <SummaryCard
            summary={view.summary}
            progress={view.progress}
            budget={view.budget}
            onSaveBudget={(amount) => saveBudget(month, amount)}
          />

          {view.standingOrders.length > 0 && (
            <button type="button" className="bulk-button" onClick={() => void markStandingOrders()}>
              Odhacz zlecenia ({view.standingOrders.length})
            </button>
          )}

          {view.sections.length === 0 && view.trackers.length === 0 && (
            <p className="hint">Brak pozycji w tym miesiącu.</p>
          )}
          {view.sections.map((section) => (
            <section key={section.id} className="entry-section">
              <h3 className="section-heading">
                {section.color && <span className="group-swatch" style={{ background: section.color }} aria-hidden="true" />}
                <span className="section-label">{section.label}</span>
                <span className="section-total">{formatPLN(section.total)}</span>
              </h3>
              <ul className="entry-list">
                {section.rows.map((row) => (
                  <EntryRow
                    key={row.entry.id}
                    row={row}
                    onTogglePaid={() => toggle(row)}
                    onOpen={() => setEditingId(row.entry.id)}
                  />
                ))}
              </ul>
            </section>
          ))}

          {view.trackers.length > 0 && (
            <details className="entry-section trackers">
              <summary>
                <h3>Salda ({view.trackers.length})</h3>
              </summary>
              <ul className="entry-list">
                {view.trackers.map((row) => (
                  <EntryRow key={row.entry.id} row={row} onOpen={() => setEditingId(row.entry.id)} />
                ))}
              </ul>
            </details>
          )}

          <button type="button" className="add-button primary" onClick={() => setAdding(true)}>
            + Dodaj pozycję
          </button>

          {editing && (
            <EditEntrySheet
              key={editing.entry.id}
              row={editing}
              onSaveEntry={saveEntry}
              onSaveCategory={saveCategory}
              onDelete={() => void remove(editing)}
              onClose={() => setEditingId(null)}
            />
          )}
          {adding && data && (
            <AddEntrySheet
              year={year}
              month={month}
              categories={data.categories}
              groups={data.groups}
              addable={view.addable}
              onSaveEntry={saveEntry}
              onSaveCategory={saveCategory}
              lastEntryBefore={lastEntryBefore}
              onClose={() => setAdding(false)}
            />
          )}
        </>
      )}

      {toast && <Toast key={toast.id} toast={toast} onDismiss={dismissToast} />}
    </section>
  )
}
