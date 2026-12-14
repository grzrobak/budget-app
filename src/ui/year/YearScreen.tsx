import { useCallback, useMemo, useState } from 'react'
import type { EntryInput } from '../../data'
import { formatAmount, parsePLN, toInputValue } from '../../domain/money'
import { inheritedMethod, MONTH_NAMES, togglePaid } from '../../domain/monthView'
import { yearSummary, type MonthSummary } from '../../domain/summary'
import type { Category, Entry, Month } from '../../domain/types'
import { yearGrid } from '../../domain/yearGrid'
import { useYearData } from '../month/useYearData'
import { MONTHS_SHORT } from '../months'
import Toast, { type ToastData } from '../Toast'
import CellInput, { type Move } from './CellInput'
import EntryCell from './EntryCell'
import NewYearPanel from './NewYearPanel'

type Editing = { kind: 'entry'; categoryId: string; month: Month } | { kind: 'budget'; month: Month } | null

const SUMMARY_ROWS: [Exclude<keyof MonthSummary, 'budzet' | 'nadwyzka'>, string][] = [
  ['koszty', 'Koszty'],
  ['kosztyBezOszczedzania', 'Koszty bez oszczędzania'],
  ['dochod', 'Dochód'],
  ['zostaje', 'Zostaje'],
]

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)

const toInput = ({ id: _id, updatedAt: _u, ...rest }: Entry): EntryInput => rest

const nextMonth = (month: Month, move: Move): Month | null => {
  if (move === 'next') return month < 12 ? month + 1 : null
  if (move === 'prev') return month > 1 ? month - 1 : null
  return null
}

export default function YearScreen() {
  const today = new Date()
  const currentYear = today.getFullYear()
  const currentMonth = today.getMonth() + 1
  const [year, setYear] = useState(currentYear)
  const { data, error, saveEntry, deleteEntry, restoreEntry, saveBudget, lastEntryBefore } = useYearData(year)
  const [editing, setEditing] = useState<Editing>(null)
  const [toast, setToast] = useState<ToastData | null>(null)
  const [planning, setPlanning] = useState(false)
  const dismissToast = useCallback(() => setToast(null), [])

  const view = useMemo(() => {
    if (!data) return null
    const summary = yearSummary(year, data.entries, data.categories, data.budgets)
    const budgets = MONTHS.map((m) => data.budgets.find((b) => b.month === m)?.amount ?? null)
    const nadwyzka = summary.months.map((s, i) => (budgets[i] === null ? null : s.nadwyzka))
    return {
      sections: yearGrid(data.categories, data.groups, data.entries, year, currentYear),
      summary,
      budgets,
      nadwyzka,
      budgetTotal: budgets.reduce<number>((sum, b) => sum + (b ?? 0), 0),
      nadwyzkaTotal: nadwyzka.reduce<number>((sum, n) => sum + (n ?? 0), 0),
    }
  }, [data, year])

  const isCurrent = (month: Month) => year === currentYear && month === currentMonth
  const colClass = (month: Month) => (isCurrent(month) ? 'current-month' : undefined)

  function changeYear(delta: number) {
    setEditing(null)
    setYear((y) => y + delta)
  }

  /**
   * Zatwierdzenie komórki wpisu. Walidacja jest synchroniczna: przy poprawnej wartości od razu przechodzimy
   * do następnej komórki (żeby nie gubić szybko wpisywanych znaków), a zapis idzie w tle.
   * Zwraca false, gdy tekst nie jest kwotą (komórka zostaje w edycji).
   */
  function commitEntry(category: Category, month: Month, existing: Entry | undefined, text: string, move: Move) {
    const trimmed = text.trim()
    const amount = trimmed === '' ? null : parsePLN(trimmed)
    if (trimmed !== '' && amount === null) return false
    const next = nextMonth(month, move)
    setEditing(next ? { kind: 'entry', categoryId: category.id, month: next } : null)
    void saveCell(category, month, existing, amount)
    return true
  }

  async function saveCell(category: Category, month: Month, existing: Entry | undefined, amount: number | null) {
    if (amount === null) {
      if (!existing) return
      await deleteEntry(existing.id)
      setToast({
        id: Date.now(),
        message: `Usunięto „${category.name}” (${MONTH_NAMES[month - 1]})`,
        onUndo: () => void restoreEntry(existing),
      })
    } else if (existing) {
      if (amount !== existing.amount) await saveEntry({ ...toInput(existing), amount })
    } else {
      const method = category.kind === 'tracker' ? null : inheritedMethod(await lastEntryBefore(category.id, month))
      await saveEntry({ categoryId: category.id, year, month, amount, paid: false, method, note: '', includeInBalance: null })
    }
  }

  function commitBudget(month: Month, text: string, move: Move) {
    const trimmed = text.trim()
    const amount = trimmed === '' ? null : parsePLN(trimmed)
    if (trimmed !== '' && amount === null) return false
    const next = nextMonth(month, move)
    setEditing(next ? { kind: 'budget', month: next } : null)
    if (amount !== null) void saveBudget(month, amount)
    return true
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
      <nav className="month-switcher year-switcher" aria-label="Wybór roku">
        <button type="button" onClick={() => changeYear(-1)} aria-label="Poprzedni rok">
          ←
        </button>
        <h2>{year}</h2>
        <button type="button" onClick={() => changeYear(1)} aria-label="Następny rok">
          →
        </button>
      </nav>

      <div className="year-tools">
        <button type="button" onClick={() => setPlanning(true)}>
          Nowy rok: zaplanuj {year + 1}…
        </button>
      </div>

      {error && (
        <p role="alert" className="error">
          Błąd: {error}
        </p>
      )}
      {!view && !error && <p>Wczytywanie…</p>}

      {view && (
        <>
          <p className="hint year-legend">
            <span className="legend paid">zapłacone</span> · <span className="legend planned">planowane</span> ·{' '}
            <span className="legend-dot" /> notatka · kliknij kwotę, by edytować (Enter zapisuje, Tab – następny miesiąc,
            puste pole usuwa wpis)
          </p>
          <div className="year-scroll">
            <table className="year-table">
              <thead>
                <tr>
                  <th className="name-col" scope="col">
                    Pozycja
                  </th>
                  {MONTHS.map((m) => (
                    <th key={m} scope="col" className={colClass(m)}>
                      {MONTHS_SHORT[m - 1]}
                    </th>
                  ))}
                  <th scope="col" className="total-col">
                    Suma
                  </th>
                </tr>
              </thead>

              {view.sections.map((section) => (
                <tbody key={section.id} className={`group group-${section.id}`}>
                  <tr className="group-header">
                    <th className="name-col" scope="rowgroup" title={section.label}>
                      {section.color && (
                        <span className="group-swatch" style={{ background: section.color }} aria-hidden="true" />
                      )}
                      {section.label}
                    </th>
                    {section.monthTotals ? (
                      <>
                        {section.monthTotals.map((t, i) => (
                          <td key={i} className={`num ${colClass(i + 1) ?? ''}`} aria-label={`Suma: ${section.label}, ${MONTH_NAMES[i]}`}>
                            {t === 0 ? '' : formatAmount(t)}
                          </td>
                        ))}
                        <td className="total-col num">{formatAmount(section.total ?? 0)}</td>
                      </>
                    ) : (
                      <td colSpan={13} />
                    )}
                  </tr>
                  {section.rows.map(({ category, cells, total }) => (
                    <tr key={category.id}>
                      <th className="name-col" scope="row" title={category.name}>
                        {category.name}
                      </th>
                      {cells.map((entry, i) => {
                        const month = i + 1
                        const isEditing =
                          editing?.kind === 'entry' && editing.categoryId === category.id && editing.month === month
                        return (
                          <td key={month} className={colClass(month)}>
                            {isEditing ? (
                              <CellInput
                                initial={entry ? toInputValue(entry.amount) : ''}
                                label={`${category.name}, ${MONTH_NAMES[month - 1]}`}
                                onCommit={(text, move) => commitEntry(category, month, entry, text, move)}
                                onCancel={() => setEditing(null)}
                              />
                            ) : (
                              <EntryCell
                                category={category}
                                entry={entry}
                                monthName={MONTH_NAMES[month - 1]!}
                                onEdit={() => setEditing({ kind: 'entry', categoryId: category.id, month })}
                                onTogglePaid={
                                  entry && category.kind !== 'tracker'
                                    ? () => void saveEntry({ ...toInput(entry), ...togglePaid(entry) })
                                    : undefined
                                }
                              />
                            )}
                          </td>
                        )
                      })}
                      <td className="total-col num">{total === null ? '' : formatAmount(total)}</td>
                    </tr>
                  ))}
                </tbody>
              ))}

              <tbody className="summary-rows">
                {SUMMARY_ROWS.map(([key, label]) => (
                  <tr key={key}>
                    <th className="name-col" scope="row">
                      {label}
                    </th>
                    {view.summary.months.map((s, i) => (
                      <td key={i} className={`num ${colClass(i + 1) ?? ''}`}>
                        {formatAmount(s[key])}
                      </td>
                    ))}
                    <td className="total-col num">{formatAmount(view.summary.total[key])}</td>
                  </tr>
                ))}
                <tr className="budget-row">
                  <th className="name-col" scope="row">
                    Budżet
                  </th>
                  {view.budgets.map((budget, i) => {
                    const month = i + 1
                    const isEditing = editing?.kind === 'budget' && editing.month === month
                    return (
                      <td key={month} className={colClass(month)}>
                        {isEditing ? (
                          <CellInput
                            initial={budget === null ? '' : toInputValue(budget)}
                            label={`Budżet, ${MONTH_NAMES[month - 1]}`}
                            onCommit={(text, move) => commitBudget(month, text, move)}
                            onCancel={() => setEditing(null)}
                          />
                        ) : (
                          <button
                            type="button"
                            className="cell-button"
                            aria-label={`Budżet, ${MONTH_NAMES[month - 1]}: ${budget === null ? 'brak' : formatAmount(budget)}`}
                            onClick={() => setEditing({ kind: 'budget', month })}
                          >
                            {budget === null ? <span className="empty-mark">brak</span> : formatAmount(budget)}
                          </button>
                        )}
                      </td>
                    )
                  })}
                  <td className="total-col num">{formatAmount(view.budgetTotal)}</td>
                </tr>
                <tr>
                  <th className="name-col" scope="row">
                    Nadwyżka
                  </th>
                  {view.nadwyzka.map((n, i) => (
                    <td key={i} className={`num ${n !== null && n < 0 ? 'negative' : ''} ${colClass(i + 1) ?? ''}`}>
                      {n === null ? '–' : formatAmount(n)}
                    </td>
                  ))}
                  <td className={`total-col num ${view.nadwyzkaTotal < 0 ? 'negative' : ''}`}>
                    {formatAmount(view.nadwyzkaTotal)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}

      {toast && <Toast key={toast.id} toast={toast} onDismiss={dismissToast} />}
    </section>
  )
}
