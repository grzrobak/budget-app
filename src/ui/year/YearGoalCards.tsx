import { accountBalanceAt, accountYearBalances, type AccountData } from '../../domain/accounts'
import { goalProgress } from '../../domain/goals'
import { formatPLN } from '../../domain/money'
import type { Account, Category, Entry, Goal, Month, Snapshot, Withdrawal } from '../../domain/types'
import Sparkline from '../Sparkline'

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

/** Karty celów i sald: postęp, prognoza na 31.12, mini-wykres salda, wpłaty/wypłaty oszczędności. */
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
        return (
          <article key={goal.id} className="card year-card goal-card">
            <span className="year-card-label">Cel · {goal.type === 'balance' ? 'saldo' : 'wpłaty'}</span>
            <strong>{category?.name ?? account?.name ?? 'Cel'}</strong>
            <p className="year-card-value">
              {formatPLN(progress.achieved)} <small>z {formatPLN(goal.target)}</small>
            </p>
            <div className="progress">
              <div className="progress-fill" style={{ width: `${percent(progress.achieved, goal.target)}%` }} />
            </div>
            <small>
              prognoza: {formatPLN(progress.forecast)}
              {progress.reached && ' ✓'}
            </small>
          </article>
        )
      })}

      {accounts.map((account) => {
        const balances = accountYearBalances(account, year, accountData)
        const current = accountBalanceAt(account, asOf, accountData)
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
            <Sparkline values={balances} label={`Saldo konta ${account.name} w ${year}`} />
            <small>prognoza 31.12: {formatPLN(balances[11] ?? 0)}</small>
            {account.type === 'savings' && (
              <small>
                wpłaty {formatPLN(contributions)} · wypłaty {formatPLN(withdrawalsTotal)}
              </small>
            )}
          </article>
        )
      })}
    </div>
  )
}
