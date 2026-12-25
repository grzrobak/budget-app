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
import { laterEntriesToChange, monthGroups } from '../../domain/monthGroups'
import { manualRows, standingOrderSummary, type PaymentRow } from '../../domain/monthDashboard'
import { formatPLN, formatZl, type Grosze } from '../../domain/money'
import { monthSummary, paidProgress } from '../../domain/summary'
import type { Category, Entry, Month, YearMonth } from '../../domain/types'
import Toast, { type ToastData } from '../Toast'
import AddEntrySheet from './AddEntrySheet'
import EditEntrySheet from './EditEntrySheet'
import EntryItem from './EntryItem'
import SummaryCard from './SummaryCard'
import BackupReminder from './BackupReminder'
import { useYearData } from './useYearData'

const toInput = ({ id: _id, updatedAt: _u, deletedAt: _d, ...rest }: Entry): EntryInput => rest

/** Podpis w „Do zapłaty”: tylko to, co pomaga zapłacić – ostrzeżenie o wyższej kwocie. */
const payHint = (row: PaymentRow): string | undefined =>
  row.deviation.deviates && row.usual.average !== 0 ? `zwykle ok. ${formatZl(row.usual.average)}` : undefined

export default function MonthScreen({ start }: { start?: YearMonth }) {
  const now = new Date()
  const [{ year, month }, setYm] = useState<{ year: number; month: Month }>({
    year: start?.year ?? now.getFullYear(),
    month: start?.month ?? now.getMonth() + 1,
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
  /** Wpis, którego kwotę zmieniamy w wierszu. */
  const [amountId, setAmountId] = useState<string | null>(null)
  const [mode, setMode] = useState<'pay' | 'all'>(start ? 'all' : 'pay')
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set())
  const [showZero, setShowZero] = useState<ReadonlySet<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const [toast, setToast] = useState<ToastData | null>(null)
  // Najnowsze wpisy – „Cofnij” sprawdza, czy coś zmieniło się od operacji zbiorczej.
  const entriesRef = useRef<Entry[]>([])
  useEffect(() => {
    entriesRef.current = data?.entries ?? []
  }, [data])

  const showToast = (message: string, onUndo?: () => void, action?: ToastData['action']) =>
    setToast({ id: Date.now(), message, onUndo, action })
  const dismissToast = useCallback(() => setToast(null), [])

  const view = useMemo(() => {
    if (!data) return null
    const monthEntries = data.entries.filter((e) => e.month === month)
    const budget = data.budgets.find((b) => b.month === month)?.amount ?? null
    const history = [...data.previousEntries, ...data.entries]
    return {
      summary: monthSummary(monthEntries, data.categories, budget ?? 0),
      progress: paidProgress(monthEntries, data.categories),
      budget,
      addable: addableCategories(data.categories, data.entries, year, month),
      manual: manualRows(data.entries, data.categories, history, year, month),
      standing: standingOrderSummary(data.entries, data.categories, year, month),
      groups: monthGroups(history, data.categories, data.groups, year, month),
    }
  }, [data, year, month])

  const editableRows: MonthRow<Category>[] = view
    ? view.groups.flatMap((g) => [...g.rows, ...g.zeroRows])
    : []
  const editing = editableRows.find((r) => r.entry.id === editingId)

  const go = (delta: number) => {
    setEditingId(null)
    setAmountId(null)
    // „Cofnij” dotyczy miesiąca, z którego wychodzimy.
    setToast(null)
    setYm(shiftMonth(year, month, delta))
  }

  const toggleIn = (set: ReadonlySet<string>, id: string) => {
    const next = new Set(set)
    if (!next.delete(id)) next.add(id)
    return next
  }

  async function toggle({ entry, category }: MonthRow<Category>) {
    const saved = await saveEntry({ ...toInput(entry), ...togglePaid(entry) })
    // W „Do zapłaty” wiersz znika z listy, więc potwierdzamy i dajemy cofnąć.
    if (mode === 'pay' && saved.paid) showToast(`${category.name}: zapłacone`, () => void undo([entry], [saved]))
  }

  /** Zmienia kwotę tylko w tym miesiącu; kolejne miesiące dopiero po wyborze „Zmień też kolejne”. */
  async function saveAmount({ entry, category }: MonthRow<Category>, amount: Grosze) {
    setAmountId(null)
    if (amount === entry.amount) return
    const saved = await saveEntry({ ...toInput(entry), amount })
    const later = laterEntriesToChange(entriesRef.current, entry, entry.amount, amount)
    showToast(
      `${category.name}: zmieniono tylko ${MONTH_NAMES[month - 1]}`,
      () => void undo([entry], [saved]),
      later.length === 0
        ? undefined
        : { label: 'Zmień też kolejne', onClick: () => void saveLater(category.name, entry, saved, later, amount) },
    )
  }

  async function saveLater(name: string, before: Entry, saved: Entry, later: Entry[], amount: Grosze) {
    const after = await saveEntries(later.map((e) => ({ ...toInput(e), amount })))
    showToast(
      `${name}: ${formatPLN(amount)} także w ${later.length} ${pluralPl(later.length, 'kolejnym miesiącu', 'kolejnych miesiącach', 'kolejnych miesiącach')}`,
      () => void undo([before, ...later], [saved, ...after]),
    )
  }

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
    showToast(`Odhaczono ${n} ${pluralPl(n, 'zlecenie', 'zlecenia', 'zleceń')}`, () => void undo(before, after))
  }

  async function undo(before: Entry[], after: Entry[]) {
    const { restore, skipped } = undoableEntries(before, after, entriesRef.current)
    if (restore.length > 0) await saveEntries(restore.map(toInput))
    if (skipped > 0) {
      showToast(
        `Cofnięto ${restore.length}, pominięto ${skipped} ${pluralPl(skipped, 'wpis zmieniony', 'wpisy zmienione', 'wpisów zmienionych')} w międzyczasie`,
      )
    }
  }

  const unpaidStanding = view?.standing.rows.filter((r) => !r.entry.paid).length ?? 0

  const item = (row: MonthRow<Category>, hint?: string) => (
    <EntryItem
      key={row.entry.id}
      entry={row.entry}
      category={row.category}
      hint={hint}
      editing={amountId === row.entry.id}
      onEdit={() => {
        setToast(null)
        setAmountId(row.entry.id)
      }}
      onCancel={() => setAmountId(null)}
      onSave={(amount) => void saveAmount(row, amount)}
      onTogglePaid={() => void toggle(row)}
      onDetails={() => setEditingId(row.entry.id)}
    />
  )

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
            budget={view.budget}
            safetyBuffer={data.settings.safetyBuffer}
            onSaveBudget={(amount) => saveBudget(month, amount)}
          />

          <div className="segmented month-mode" role="group" aria-label="Co pokazać">
            <button type="button" aria-pressed={mode === 'pay'} onClick={() => setMode('pay')}>
              Do zapłaty ({view.progress.unpaid.count})
            </button>
            <button type="button" aria-pressed={mode === 'all'} onClick={() => setMode('all')}>
              Wszystko
            </button>
          </div>

          {mode === 'pay' && (
            <>
              {view.progress.unpaid.count === 0 ? (
                <p className="all-paid">
                  <span className="done-mark" aria-hidden="true" />
                  {view.progress.paid.count > 0 ? 'Wszystko opłacone' : 'Nic do zapłaty w tym miesiącu'}
                </p>
              ) : (
                <p className="pay-left">Zostało do zapłaty {formatZl(view.progress.unpaid.amount)}</p>
              )}
              <ul className="items">{view.manual.map((row) => item(row, payHint(row)))}</ul>
              {unpaidStanding > 0 && (
                <div className="standing-line">
                  <span>
                    Zlecenia stałe: {unpaidStanding}
                    <small>{formatZl(view.standing.unpaid)}</small>
                  </span>
                  <button type="button" onClick={() => void markStandingOrders()}>
                    Odhacz wszystkie
                  </button>
                </div>
              )}
            </>
          )}

          {mode === 'all' && (
            <>
              {view.groups.map((group) => {
                const open = openGroups.has(group.id)
                const zeroOpen = showZero.has(group.id)
                return (
                  <section key={group.id} className="month-group">
                    <button
                      type="button"
                      className="group-row"
                      aria-expanded={open}
                      onClick={() => setOpenGroups((set) => toggleIn(set, group.id))}
                    >
                      <span className="chevron" aria-hidden="true" />
                      <span className="group-text">
                        <span>{group.label}</span>
                        {group.excess > 0 && <small className="excess">{formatZl(group.excess)} więcej niż zwykle</small>}
                        {group.rows.length > 0 && (
                          <small className={group.allPaid ? 'positive' : undefined}>
                            {group.allPaid
                              ? `✓ ${group.kind === 'income' ? 'wszystko wpłynęło' : 'wszystko zapłacone'}`
                              : `${group.kind === 'income' ? 'wpłynęło' : 'zapłacone'} ${group.paidCount} z ${group.rows.length}`}
                          </small>
                        )}
                      </span>
                      <strong>{formatZl(group.total)}</strong>
                    </button>
                    {open && (
                      <>
                        <ul className="items">
                          {group.rows.map((row) => item(row, row.entry.method === 'standing_order' ? 'zlecenie stałe' : undefined))}
                          {zeroOpen && group.zeroRows.map((row) => item(row))}
                        </ul>
                        {group.zeroRows.length > 0 && (
                          <button
                            type="button"
                            className="zero-toggle"
                            aria-expanded={zeroOpen}
                            onClick={() => setShowZero((set) => toggleIn(set, group.id))}
                          >
                            {zeroOpen ? 'Ukryj zakończone' : `Zakończone (0 zł): ${group.zeroRows.length}`}
                          </button>
                        )}
                      </>
                    )}
                  </section>
                )
              })}
              <button type="button" className="add-button" onClick={() => setAdding(true)}>
                + Dodaj pozycję od tego miesiąca
              </button>
            </>
          )}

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
