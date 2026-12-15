import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { EntryInput } from '../../data'
import {
  addableCategories,
  MONTH_NAMES,
  pluralPl,
  shiftMonth,
  togglePaid,
  undoableEntries,
  type MonthRow,
} from '../../domain/monthView'
import { groupSpending, manualRows, standingOrderSummary } from '../../domain/monthDashboard'
import { formatPLN } from '../../domain/money'
import { monthSummary, paidProgress } from '../../domain/summary'
import type { Category, Entry, Month } from '../../domain/types'
import Toast, { type ToastData } from '../Toast'
import AddEntrySheet from './AddEntrySheet'
import EditEntrySheet from './EditEntrySheet'
import EntryRow from './EntryRow'
import GoalsSection from './GoalsSection'
import ManualPayments from './ManualPayments'
import SpendingSection from './SpendingSection'
import StandingOrders from './StandingOrders'
import SummaryCard from './SummaryCard'
import BackupReminder from './BackupReminder'
import { useYearData } from './useYearData'

const toInput = ({ id: _id, updatedAt: _u, deletedAt: _d, ...rest }: Entry): EntryInput => rest

export default function MonthScreen() {
  const now = new Date()
  const [{ year, month }, setYm] = useState<{ year: number; month: Month }>({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
  })
  const {
    data,
    error,
    saveEntry,
    saveEntries,
    deleteEntry,
    restoreEntry,
    saveCategory,
    saveBudget,
    savePlanRule,
    lastEntryBefore,
    loadEntries,
  } = useYearData(year)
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
    const history = [...data.previousEntries, ...data.entries]
    const categoriesById = new Map(data.categories.map((c) => [c.id, c]))
    const incomeRows = monthEntries
      .flatMap((entry) => {
        const category = categoriesById.get(entry.categoryId)
        return category?.kind === 'income' ? [{ entry, category }] : []
      })
      .sort((a, b) => a.category.order - b.category.order)
    return {
      summary: monthSummary(monthEntries, data.categories, budget ?? 0),
      progress: paidProgress(monthEntries, data.categories),
      budget,
      addable: addableCategories(data.categories, data.entries, year, month),
      manual: manualRows(data.entries, data.categories, history, year, month),
      standing: standingOrderSummary(data.entries, data.categories, year, month),
      spending: groupSpending(history, data.categories, data.groups, year, month),
      incomeRows,
      incomeTotal: incomeRows.reduce((sum, r) => sum + r.entry.amount, 0),
    }
  }, [data, year, month])

  const editableRows: MonthRow<Category>[] = view
    ? [...view.manual, ...view.standing.rows, ...view.incomeRows]
    : []
  const editing = editableRows.find((r) => r.entry.id === editingId)

  const go = (delta: number) => {
    setEditingId(null)
    setYm(shiftMonth(year, month, delta))
  }

  const toggle = (entry: Entry) => void saveEntry({ ...toInput(entry), ...togglePaid(entry) })

  async function remove(row: MonthRow<Category>) {
    setEditingId(null)
    await deleteEntry(row.entry.id)
    showToast(`Usunięto „${row.category.name}”`, () => void restoreEntry(row.entry))
  }

  async function markStandingOrders() {
    if (!view) return
    const before = view.standing.rows.filter((r) => !r.entry.paid).map((r) => r.entry)
    if (before.length === 0) return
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

      {view && data && (
        <>
          <BackupReminder hasData={data.categories.length > 0} />
          <SummaryCard
            summary={view.summary}
            progress={view.progress}
            budget={view.budget}
            safetyBuffer={data.settings.safetyBuffer}
            onSaveBudget={(amount) => saveBudget(month, amount)}
          />

          <ManualPayments
            rows={view.manual}
            groups={data.groups}
            onTogglePaid={(row) => toggle(row.entry)}
            onOpen={(row) => setEditingId(row.entry.id)}
          />

          <StandingOrders
            summary={view.standing}
            onMarkAll={() => void markStandingOrders()}
            onTogglePaid={toggle}
            onOpen={({ entry }) => setEditingId(entry.id)}
          />

          {view.incomeRows.length > 0 && (
            <section className="entry-section">
              <h3 className="section-heading">
                <span className="section-label">Przychody</span>
                <span className="section-total">{formatPLN(view.incomeTotal)}</span>
              </h3>
              <ul className="entry-list">
                {view.incomeRows.map((row) => (
                  <EntryRow
                    key={row.entry.id}
                    row={row}
                    onTogglePaid={() => toggle(row.entry)}
                    onOpen={() => setEditingId(row.entry.id)}
                  />
                ))}
              </ul>
            </section>
          )}

          <SpendingSection rows={view.spending} month={month} />

          <GoalsSection
            goals={data.goals}
            categories={data.categories}
            accounts={data.accounts}
            entries={data.entries}
            previousEntries={data.previousEntries}
            snapshots={data.snapshots}
            withdrawals={data.withdrawals}
            year={year}
            month={month}
          />

          <button type="button" className="add-button primary" onClick={() => setAdding(true)}>
            + Dodaj pozycję od tego miesiąca
          </button>

          {editing && (
            <EditEntrySheet
              key={editing.entry.id}
              row={editing}
              entries={data.entries}
              history={data.previousEntries}
              goals={data.goals}
              accounts={data.accounts}
              snapshots={data.snapshots}
              withdrawals={data.withdrawals}
              safetyBuffer={data.settings.safetyBuffer}
              summary={view.summary}
              onSaveEntry={saveEntry}
              onSaveEntries={saveEntries}
              onLoadEntries={loadEntries}
              onDelete={() => void remove(editing)}
              onClose={() => setEditingId(null)}
            />
          )}
          {adding && (
            <AddEntrySheet
              year={year}
              month={month}
              categories={data.categories}
              groups={data.groups}
              addable={view.addable}
              entries={data.entries}
              onSaveEntries={saveEntries}
              onSaveCategory={saveCategory}
              onSavePlanRule={savePlanRule}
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
