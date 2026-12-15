import { formatAmount, toInputValue, type Grosze } from '../../domain/money'
import { MONTH_NAMES } from '../../domain/monthView'
import type { YearSummary } from '../../domain/summary'
import type { Category, Month } from '../../domain/types'
import type { YearGridSection } from '../../domain/yearGrid'
import { MONTHS_SHORT } from '../months'
import CellInput, { type Move } from './CellInput'

interface Props {
  year: number
  sections: readonly YearGridSection[]
  summary: YearSummary
  budgets: readonly (Grosze | null)[]
  nadwyzka: readonly (Grosze | null)[]
  budgetTotal: Grosze
  nadwyzkaTotal: Grosze
  /** Wliczane przychody w miesiącach i za rok. */
  incomeMonths: readonly Grosze[]
  incomeTotal: Grosze
  previous: { income: Grosze; zostaje: Grosze; nadwyzka: Grosze; budget: Grosze }
  currentYear: number
  currentMonth: number
  expanded: ReadonlySet<string>
  onToggleGroup: (id: string) => void
  onCell: (category: Category, month: Month) => void
  editingBudget: Month | null
  onEditBudget: (month: Month | null) => void
  onCommitBudget: (month: Month, text: string, move: Move) => boolean
}

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)

const previousText = (value: Grosze | null): string => (value === null || value === 0 ? '' : formatAmount(value))

/** Tabela roku: grupy × miesiące, suma i poprzedni rok; grupa rozwija pozycje (plan / rzeczywistość). */
export default function YearTable({
  year,
  sections,
  summary,
  budgets,
  nadwyzka,
  budgetTotal,
  nadwyzkaTotal,
  incomeMonths,
  incomeTotal,
  previous,
  currentYear,
  currentMonth,
  expanded,
  onToggleGroup,
  onCell,
  editingBudget,
  onEditBudget,
  onCommitBudget,
}: Props) {
  const colClass = (month: Month) => (year === currentYear && month === currentMonth ? 'current-month' : undefined)

  return (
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
            <th scope="col" className="total-col prev-col">
              Poprz. rok
            </th>
          </tr>
        </thead>

        {sections.map((section) => {
          const isExpanded = expanded.has(section.id)
          return (
            <tbody key={section.id} className={`group group-${section.id}`}>
              <tr className="group-header">
                <th className="name-col" scope="rowgroup">
                  <button
                    type="button"
                    className="group-toggle"
                    aria-expanded={isExpanded}
                    onClick={() => onToggleGroup(section.id)}
                  >
                    <span className="chevron" aria-hidden="true">
                      {isExpanded ? '▾' : '▸'}
                    </span>
                    {section.color && (
                      <span className="group-swatch" style={{ background: section.color }} aria-hidden="true" />
                    )}
                    <span className="group-label">{section.label}</span>
                    <small className="group-count">{section.rows.length}</small>
                  </button>
                </th>
                {section.monthTotals ? (
                  <>
                    {section.monthTotals.map((total, i) => {
                      const info = section.months?.[i]
                      return (
                        <td
                          key={i}
                          className={`num ${colClass(i + 1) ?? ''} ${info?.deviates ? 'deviates' : ''}`}
                          title={info ? `zwykle ${formatAmount(info.usual)}` : undefined}
                        >
                          {total === 0 ? '' : formatAmount(total)}
                        </td>
                      )
                    })}
                    <td className="total-col num">{formatAmount(section.total ?? 0)}</td>
                    <td className="total-col num prev-col">{previousText(section.previousTotal)}</td>
                  </>
                ) : (
                  <>
                    <td colSpan={12} />
                    <td className="total-col num" />
                    <td className="total-col num prev-col" />
                  </>
                )}
              </tr>

              {isExpanded &&
                section.rows.map(({ category, cells, total, previousTotal }) => (
                  <tr key={category.id} className="entry-row-table">
                    <th className="name-col category-name" scope="row" title={category.name}>
                      {category.name}
                      {category.archived && <small className="hint"> · archiw.</small>}
                    </th>
                    {cells.map((entry, i) => {
                      const month = i + 1
                      return (
                        <td key={month} className={colClass(month)}>
                          <button
                            type="button"
                            className={`cell-button${entry?.paid ? ' paid' : ''}`}
                            aria-label={`${category.name}, ${MONTH_NAMES[i]}: ${entry ? formatAmount(entry.amount) : 'puste'}`}
                            onClick={() => onCell(category, month)}
                          >
                            {entry ? (
                              <>
                                <span className="actual">{formatAmount(entry.amount)}</span>
                                {entry.planned !== entry.amount && (
                                  <span className="planned">plan {formatAmount(entry.planned)}</span>
                                )}
                              </>
                            ) : (
                              <span className="empty-mark">–</span>
                            )}
                          </button>
                        </td>
                      )
                    })}
                    <td className="total-col num">{total === null ? '' : formatAmount(total)}</td>
                    <td className="total-col num prev-col">{previousText(previousTotal)}</td>
                  </tr>
                ))}
            </tbody>
          )
        })}

        <tbody className="summary-rows">
          <tr>
            <th className="name-col" scope="row">
              Przychody
            </th>
            {incomeMonths.map((value, i) => (
              <td key={i} className={`num ${colClass(i + 1) ?? ''}`}>
                {formatAmount(value)}
              </td>
            ))}
            <td className="total-col num">{formatAmount(incomeTotal)}</td>
            <td className="total-col num prev-col">{formatAmount(previous.income)}</td>
          </tr>

          <tr>
            <th className="name-col" scope="row">
              Zostaje
            </th>
            {summary.months.map((s, i) => (
              <td key={i} className={`num ${colClass(i + 1) ?? ''}`}>
                {formatAmount(s.zostaje)}
              </td>
            ))}
            <td className="total-col num">{formatAmount(summary.total.zostaje)}</td>
            <td className="total-col num prev-col">{formatAmount(previous.zostaje)}</td>
          </tr>

          <tr className="budget-row">
            <th className="name-col" scope="row">
              Budżet
            </th>
            {budgets.map((budget, i) => {
              const month = i + 1
              return (
                <td key={month} className={colClass(month)}>
                  {editingBudget === month ? (
                    <CellInput
                      initial={budget === null ? '' : toInputValue(budget)}
                      label={`Budżet, ${MONTH_NAMES[month - 1]}`}
                      onCommit={(text, move) => onCommitBudget(month, text, move)}
                      onCancel={() => onEditBudget(null)}
                    />
                  ) : (
                    <button
                      type="button"
                      className="cell-button"
                      aria-label={`Budżet, ${MONTH_NAMES[month - 1]}: ${budget === null ? 'brak' : formatAmount(budget)}`}
                      onClick={() => onEditBudget(month)}
                    >
                      {budget === null ? <span className="empty-mark">brak</span> : formatAmount(budget)}
                    </button>
                  )}
                </td>
              )
            })}
            <td className="total-col num">{formatAmount(budgetTotal)}</td>
            <td className="total-col num prev-col">{formatAmount(previous.budget)}</td>
          </tr>

          <tr>
            <th className="name-col" scope="row">
              Nadwyżka
            </th>
            {nadwyzka.map((n, i) => (
              <td key={i} className={`num ${n !== null && n < 0 ? 'negative' : ''} ${colClass(i + 1) ?? ''}`}>
                {n === null ? '–' : formatAmount(n)}
              </td>
            ))}
            <td className={`total-col num ${nadwyzkaTotal < 0 ? 'negative' : ''}`}>{formatAmount(nadwyzkaTotal)}</td>
            <td className="total-col num prev-col">{formatAmount(previous.nadwyzka)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}
