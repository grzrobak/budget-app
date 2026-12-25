import { useCallback, useMemo, useState } from 'react'
import { MONTH_NAMES } from '../../domain/monthView'
import { monthSummary, yearSummary } from '../../domain/summary'
import { incomeIncluded, type Entry, type Id, type Month, type YearMonth } from '../../domain/types'
import { unusualEntries, yearGrid } from '../../domain/yearGrid'
import EditEntrySheet from '../month/EditEntrySheet'
import { useYearData } from '../month/useYearData'
import Toast, { type ToastData } from '../Toast'
import NewYearPanel from './NewYearPanel'
import UnusualList from './UnusualList'
import YearGoalCards from './YearGoalCards'
import YearMonthList from './YearMonthList'
import YearSummaryCards from './YearSummaryCards'
import YearTable from './YearTable'

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)

type EditingCell = { categoryId: Id; month: Month } | null

interface Props {
  /** Dotknięcie miesiąca na telefonie – przejście do ekranu Miesiąc. */
  onOpenMonth: (ym: YearMonth) => void
}

export default function YearScreen({ onOpenMonth }: Props) {
  const today = new Date()
  const currentYear = today.getFullYear()
  const currentMonth = today.getMonth() + 1
  const [year, setYear] = useState(currentYear)
  const {
    data,
    error,
    saveEntry,
    saveEntries,
    deleteEntry,
    restoreEntry,
    loadEntries,
  } = useYearData(year)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [tableMode, setTableMode] = useState<'groups' | 'all'>('groups')
  const [editing, setEditing] = useState<EditingCell>(null)
  const [toast, setToast] = useState<ToastData | null>(null)
  const [planning, setPlanning] = useState(false)
  const dismissToast = useCallback(() => setToast(null), [])

  const view = useMemo(() => {
    if (!data) return null
    const summary = yearSummary(year, data.entries, data.categories, data.budgets)
    const previousSummary = yearSummary(year - 1, data.previousEntries, data.categories, data.previousBudgets)
    const budgets = MONTHS.map((m) => data.budgets.find((b) => b.month === m)?.amount ?? null)
    const nadwyzka = summary.months.map((s, i) => (budgets[i] === null ? null : s.nadwyzka))
    const categoriesById = new Map(data.categories.map((c) => [c.id, c]))
    const includedIncome = (e: Entry) => {
      const category = categoriesById.get(e.categoryId)
      return category?.kind === 'income' && incomeIncluded(e, category)
    }
    const incomeMonths = MONTHS.map((m) =>
      data.entries.filter((e) => e.month === m && includedIncome(e)).reduce((sum, e) => sum + e.amount, 0),
    )
    return {
      summary,
      previousSummary,
      budgets,
      nadwyzka,
      budgetTotal: budgets.reduce<number>((sum, b) => sum + (b ?? 0), 0),
      nadwyzkaTotal: nadwyzka.reduce<number>((sum, n) => sum + (n ?? 0), 0),
      incomeMonths,
      incomeTotal: incomeMonths.reduce((a, b) => a + b, 0),
      previousIncome: data.previousEntries.filter(includedIncome).reduce((sum, e) => sum + e.amount, 0),
      previousBudgetTotal: data.previousBudgets.reduce((sum, b) => sum + b.amount, 0),
      // Salda mają własne miejsce (ekran Cele); wiersze z arkusza pokazujemy tylko wtedy, gdy mają wartości.
      grid: yearGrid(data.categories, data.groups, data.entries, year, currentYear, data.previousEntries).filter(
        (s) => s.kind !== 'tracker' || s.rows.some((r) => r.cells.some(Boolean)),
      ),
      unusual: unusualEntries(data.entries, data.categories, data.previousEntries, year),
    }
  }, [data, year, currentYear])

  const editingCategory = editing && data ? data.categories.find((c) => c.id === editing.categoryId) : undefined
  const editingEntry =
    editing && data ? data.entries.find((e) => e.categoryId === editing.categoryId && e.month === editing.month) : undefined
  /** Wpis do panelu: istniejący albo tymczasowy (pusty miesiąc) – zapis utworzy komórkę. */
  const sheetEntry: Entry | null =
    editing && editingCategory
      ? (editingEntry ?? {
          id: '',
          categoryId: editingCategory.id,
          year,
          month: editing.month,
          planned: 0,
          amount: 0,
          paid: false,
          method: null,
          note: '',
          updatedAt: 0,
        })
      : null
  const sheetSummary =
    editing && data
      ? monthSummary(
          data.entries.filter((e) => e.month === editing.month),
          data.categories,
          data.budgets.find((b) => b.month === editing.month)?.amount ?? 0,
        )
      : null

  function changeYear(delta: number) {
    setEditing(null)
    setExpanded(new Set())
    setYear((y) => y + delta)
  }

  function toggleGroup(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  /** „Wszystkie pozycje" = wszystkie grupy rozwinięte. */
  const expandedGroups = useMemo(
    () => (tableMode === 'all' && view ? new Set(view.grid.map((s) => s.id)) : expanded),
    [tableMode, expanded, view],
  )

  async function removeEntry(entry: Entry) {
    setEditing(null)
    await deleteEntry(entry.id)
    setToast({
      id: Date.now(),
      message: `Usunięto „${data?.categories.find((c) => c.id === entry.categoryId)?.name ?? 'wpis'}” (${MONTH_NAMES[entry.month - 1]})`,
      onUndo: () => void restoreEntry(entry),
    })
  }

  if (planning) {
    return (
      <NewYearPanel
        sourceYear={year}
        onCancel={() => setPlanning(false)}
        onDone={(target) => {
          setPlanning(false)
          setEditing(null)
          setYear(target)
          setToast({ id: Date.now(), message: `Utworzono plan na ${target}` })
        }}
      />
    )
  }

  return (
    <section className="year">
      <div className="year-top">
        <nav className="month-switcher year-switcher" aria-label="Wybór roku">
          <button type="button" onClick={() => changeYear(-1)} aria-label="Poprzedni rok">
            ←
          </button>
          <h2>{year}</h2>
          <button type="button" onClick={() => changeYear(1)} aria-label="Następny rok">
            →
          </button>
        </nav>
        <div className="year-top-actions">
          <div className="segmented wide-only" role="group" aria-label="Widok tabeli">
            <button type="button" aria-pressed={tableMode === 'groups'} onClick={() => setTableMode('groups')}>
              Grupy
            </button>
            <button type="button" aria-pressed={tableMode === 'all'} onClick={() => setTableMode('all')}>
              Wszystkie pozycje
            </button>
          </div>
          <button type="button" className="primary" onClick={() => setPlanning(true)}>
            Zaplanuj {year + 1} →
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="error">
          Błąd: {error}
        </p>
      )}
      {!view && !error && <p>Wczytywanie…</p>}

      {view && data && (
        <>
          <div className="phone-only">
            <YearMonthList
              year={year}
              surplus={view.nadwyzka}
              total={view.nadwyzkaTotal}
              safetyBuffer={data.settings.safetyBuffer}
              currentMonth={year === currentYear ? currentMonth : null}
              onOpen={(month) => onOpenMonth({ year, month })}
            />
          </div>

          <div className="wide-only">
          <YearSummaryCards
            summary={view.summary}
            incomeTotal={view.incomeTotal}
            budgets={view.budgets}
            safetyBuffer={data.settings.safetyBuffer}
          />

          <YearGoalCards
            goals={data.goals}
            accounts={data.accounts}
            categories={data.categories}
            entries={data.entries}
            previousEntries={data.previousEntries}
            snapshots={data.snapshots}
            withdrawals={data.withdrawals}
            year={year}
            month={currentMonth}
            currentYear={currentYear}
          />

          <div className="table-card card">
            <div className="table-card-head">
              <h3>Wydatki według grup</h3>
              <p className="hint year-legend">
                Wyraźnie więcej niż zwykle (średnia z 12 poprzednich miesięcy) jest podświetlone. Kliknij grupę, żeby
                rozwinąć pozycje (plan / rzeczywistość), albo komórkę, żeby ją edytować – także w przyszłych miesiącach.
              </p>
            </div>

            <YearTable
              year={year}
              sections={view.grid}
              summary={view.summary}
              nadwyzka={view.nadwyzka}
              nadwyzkaTotal={view.nadwyzkaTotal}
              incomeMonths={view.incomeMonths}
              incomeTotal={view.incomeTotal}
              previous={{
                income: view.previousIncome,
                zostaje: view.previousSummary.total.zostaje,
                nadwyzka: view.previousSummary.total.nadwyzka,
              }}
              currentYear={currentYear}
              currentMonth={currentMonth}
              expanded={expandedGroups}
              onToggleGroup={toggleGroup}
              onCell={(category, month) => setEditing({ categoryId: category.id, month })}
            />
          </div>

          </div>

          <UnusualList
            year={year}
            items={view.unusual}
            onOpen={(item) => setEditing({ categoryId: item.category.id, month: item.entry.month })}
          />
        </>
      )}

      {sheetEntry && editingCategory && sheetSummary && data && (
        <EditEntrySheet
          key={`${editingCategory.id}-${editing!.month}-${sheetEntry.id || 'new'}`}
          row={{ entry: sheetEntry, category: editingCategory }}
          entries={data.entries}
          history={data.previousEntries}
          goals={data.goals}
          accounts={data.accounts}
          snapshots={data.snapshots}
          withdrawals={data.withdrawals}
          safetyBuffer={data.settings.safetyBuffer}
          summary={sheetSummary}
          onSaveEntry={saveEntry}
          onSaveEntries={saveEntries}
          onLoadEntries={loadEntries}
          onDelete={editingEntry ? () => void removeEntry(editingEntry) : undefined}
          onClose={() => setEditing(null)}
        />
      )}

      {toast && <Toast key={toast.id} toast={toast} onDismiss={dismissToast} />}
    </section>
  )
}
