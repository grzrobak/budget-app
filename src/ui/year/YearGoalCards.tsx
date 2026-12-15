import { accountBalanceAt, accountYearBalances, type AccountData } from '../../domain/accounts'
import { goalProgress } from '../../domain/goals'
import { formatPLN } from '../../domain/money'
import { pluralPl } from '../../domain/monthView'
import type { Account, Category, Entry, Goal, Month, Snapshot, Withdrawal } from '../../domain/types'

interface Props {
  goals: readonly Goal[]
  accounts: readonly Account[]
  categories: readonly Category[]
  entries: readonly Entry[]
  previousEntries: readonly Entry[]
  snapshots: readonly Snapshot[]
  withdrawals: readonly Withdrawal[]
  year: number
  month: Month
  currentYear: number
}

const TYPE_LABELS: Record<Account['type'], string> = { loan: 'kredyt', savings: 'oszczędności', other: 'inne' }

const percent = (value: number, target: number): number =>
  target <= 0 ? 0 : Math.max(0, Math.min(100, Math.round((value / target) * 100)))

/** Wykres słupkowy 12 miesięcy (ostatni miesiąc wyróżniony). */
function MonthBars({ values }: { values: readonly number[] }) {
  const min = Math.min(...values, 0)
  const max = Math.max(...values, 0)
  const range = max - min || 1
  return (
    <div className="month-bars" aria-hidden="true">
      {values.map((value, i) => (
        <span
          key={i}
          className={i === values.length - 1 ? 'last' : undefined}
          style={{ height: `${Math.max(4, ((value - min) / range) * 100)}%` }}
        />
      ))}
    </div>
  )
}

/** Karty celów i sald: postęp, prognoza na 31.12, wykres salda, wpłaty/wypłaty oszczędności. */
export default function YearGoalCards({
  goals,
  accounts,
  categories,
  entries,
  previousEntries,
  snapshots,
  withdrawals,
  year,
  month,
  currentYear,
}: Props) {
  if (goals.length === 0 && accounts.length === 0) return null
  const allEntries = [...previousEntries, ...entries]
  const accountData: AccountData = { entries: allEntries, snapshots, withdrawals }
  const asOf = year === currentYear ? { year, month } : { year, month: 12 }

  return (
    <div className="year-cards year-goal-cards">
      {goals.map((goal) => {
        const category = goal.categoryId ? categories.find((c) => c.id === goal.categoryId) : undefined
        const account = goal.accountId ? accounts.find((a) => a.id === goal.accountId) : undefined
        const progress = goalProgress(goal, { asOf, entries: allEntries, account, accountData })
        const missing = goal.target - progress.achieved
        const missedMonths =
          category && goal.type === 'contributions'
            ? allEntries
                .filter((e) => e.categoryId === category.id && e.year === goal.year && e.amount === 0 && e.planned > 0)
                .map((e) => e.month)
            : []
        return (
          <article key={goal.id} className="card year-card goal-card">
            <span className="year-card-label">Cel · {goal.type === 'balance' ? 'saldo' : 'wpłaty'}</span>
            <strong>{category?.name ?? account?.name ?? 'Cel'}</strong>
            <p className="year-card-value">
              {formatPLN(progress.achieved)} <small>/ {formatPLN(goal.target)}</small>
            </p>
            <div className="progress">
              <div className="progress-fill" style={{ width: `${percent(progress.achieved, goal.target)}%` }} />
            </div>
            <small>
              {missing > 0 &&
                `Brakuje ${formatPLN(missing)}${missedMonths.length > 0 ? ` – w ${missedMonths.length} ${pluralPl(missedMonths.length, 'miesiącu', 'miesiącach', 'miesiącach')} nie było wpłaty` : ''}. `}
              prognoza: {formatPLN(progress.forecast)}
              {progress.reached && ' ✓'}
            </small>
          </article>
        )
      })}

      {accounts.map((account) => {
        const balances = accountYearBalances(account, year, accountData)
        const current = accountBalanceAt(account, asOf, accountData)
        const start = accountBalanceAt(account, { year: year - 1, month: 12 }, accountData)
        const change = (balances[11] ?? 0) - start
        const payoffYears =
          account.type === 'loan' && change < 0 && (balances[11] ?? 0) > 0
            ? Math.ceil((balances[11] ?? 0) / -change)
            : null
        const contributions = entries
          .filter((e) => e.year === year)
          .reduce((sum, e) => {
            const flow = account.flows.find((f) => f.categoryId === e.categoryId && f.factor > 0)
            return flow ? sum + e.amount * flow.factor : sum
          }, 0)
        const withdrawalsTotal = withdrawals
          .filter((w) => w.accountId === account.id && w.year === year)
          .reduce((sum, w) => sum + w.amount, 0)
        return (
          <article key={account.id} className="card year-card account-card">
            <span className="year-card-label">{TYPE_LABELS[account.type]}</span>
            <strong>{account.name}</strong>
            <p className="year-card-value">{formatPLN(current)}</p>
            <MonthBars values={balances} />
            <small>
              {change === 0
                ? 'bez zmian w roku'
                : `${change > 0 ? '+' : '−'}${formatPLN(Math.abs(change))} w ${year} (od ${formatPLN(start)})`}
              {payoffYears !== null &&
                `. W tym tempie spłata za ok. ${payoffYears} ${pluralPl(payoffYears, 'rok', 'lata', 'lat')}.`}
            </small>
            {account.type === 'savings' && (
              <small>
                wpłacone w roku {formatPLN(contributions)} · wydane z oszczędności {formatPLN(withdrawalsTotal)}
              </small>
            )}
          </article>
        )
      })}
    </div>
  )
}
