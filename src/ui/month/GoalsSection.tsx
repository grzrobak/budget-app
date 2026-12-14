import { goalProgress } from '../../domain/goals'
import { formatPLN } from '../../domain/money'
import type { Account, Category, Entry, Goal, Month, Snapshot, Withdrawal } from '../../domain/types'

interface Props {
  goals: readonly Goal[]
  categories: readonly Category[]
  accounts: readonly Account[]
  entries: readonly Entry[]
  previousEntries: readonly Entry[]
  snapshots: readonly Snapshot[]
  withdrawals: readonly Withdrawal[]
  year: number
  month: Month
}

const percent = (value: number, target: number): number =>
  target <= 0 ? 0 : Math.max(0, Math.min(100, Math.round((value / target) * 100)))

/** „Cele roku": postęp i prognoza każdego celu. */
export default function GoalsSection({
  goals,
  categories,
  accounts,
  entries,
  previousEntries,
  snapshots,
  withdrawals,
  year,
  month,
}: Props) {
  if (goals.length === 0) return null
  const allEntries = [...previousEntries, ...entries]
  const asOf = { year, month }
  return (
    <section className="entry-section goals">
      <h3 className="section-heading">
        <span className="section-label">Cele roku</span>
      </h3>
      <ul className="goal-list">
        {goals.map((goal) => {
          const category = goal.categoryId ? categories.find((c) => c.id === goal.categoryId) : undefined
          const account = goal.accountId ? accounts.find((a) => a.id === goal.accountId) : undefined
          const progress = goalProgress(goal, {
            asOf,
            entries: allEntries,
            account,
            accountData: { entries: allEntries, snapshots, withdrawals },
          })
          return (
            <li key={goal.id} className="goal-row">
              <div className="goal-head">
                <strong>{category?.name ?? account?.name ?? 'Cel'}</strong>
                <span>
                  {formatPLN(progress.achieved)} / {formatPLN(goal.target)}
                </span>
              </div>
              <div className="progress">
                <div className="progress-fill" style={{ width: `${percent(progress.achieved, goal.target)}%` }} />
              </div>
              <p className="progress-label">
                prognoza na koniec roku: {formatPLN(progress.forecast)}
                {progress.reached && ' · osiągnięty ✓'}
              </p>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
