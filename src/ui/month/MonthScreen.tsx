import { useMemo, useState } from 'react'
import {
  addableCategories,
  monthSections,
  MONTH_NAMES,
  shiftMonth,
  togglePaid,
  type MonthRow,
} from '../../domain/monthView'
import { monthSummary, paidProgress } from '../../domain/summary'
import type { Month } from '../../domain/types'
import AddEntrySheet from './AddEntrySheet'
import EditEntrySheet from './EditEntrySheet'
import EntryRow from './EntryRow'
import SummaryCard from './SummaryCard'
import { useYearData } from './useYearData'

export default function MonthScreen() {
  const now = new Date()
  const [{ year, month }, setYm] = useState<{ year: number; month: Month }>({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
  })
  const { data, error, saveEntry, saveCategory } = useYearData(year)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const view = useMemo(() => {
    if (!data) return null
    const monthEntries = data.entries.filter((e) => e.month === month)
    const budget = data.budgets.find((b) => b.month === month)?.amount ?? 0
    return {
      sections: monthSections(data.entries, data.categories, year, month),
      summary: monthSummary(monthEntries, data.categories, budget),
      progress: paidProgress(monthEntries, data.categories),
      addable: addableCategories(data.categories, data.entries, year, month),
    }
  }, [data, year, month])

  const editing: MonthRow | undefined = view?.sections.flatMap((s) => s.rows).find((r) => r.entry.id === editingId)

  const go = (delta: number) => {
    setEditingId(null)
    setYm(shiftMonth(year, month, delta))
  }

  const toggle = ({ entry }: MonthRow) => {
    const { id: _id, updatedAt: _u, ...rest } = entry
    void saveEntry({ ...rest, ...togglePaid(entry) })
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
          <SummaryCard summary={view.summary} progress={view.progress} />

          {view.sections.length === 0 && <p className="hint">Brak pozycji w tym miesiącu.</p>}
          {view.sections.map((section) => (
            <section key={section.id} className="entry-section">
              <h3>{section.label}</h3>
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

          <button type="button" className="add-button primary" onClick={() => setAdding(true)}>
            + Dodaj pozycję
          </button>

          {editing && (
            <EditEntrySheet
              key={editing.entry.id}
              row={editing}
              onSaveEntry={saveEntry}
              onSaveCategory={saveCategory}
              onClose={() => setEditingId(null)}
            />
          )}
          {adding && data && (
            <AddEntrySheet
              year={year}
              month={month}
              categories={data.categories}
              addable={view.addable}
              onSaveEntry={saveEntry}
              onSaveCategory={saveCategory}
              onClose={() => setAdding(false)}
            />
          )}
        </>
      )}
    </section>
  )
}
