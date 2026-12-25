import { goalProgress } from '../../domain/goals'
import { formatZl } from '../../domain/money'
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

/** „Cele roku": postęp każdego celu i odpowiedź, czy uda się go osiągnąć do końca roku. */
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
                  {formatZl(progress.achieved)} / {formatZl(goal.target)}
                </span>
              </div>
              <div className="progress">
                <div className="progress-fill" style={{ width: `${percent(progress.achieved, goal.target)}%` }} />
              </div>
              <p className={progress.reached ? 'goal-verdict positive' : 'goal-verdict negative'}>
                {progress.reached
                  ? '✓ Na koniec roku cel będzie osiągnięty'
                  : `Na koniec roku zabraknie ${formatZl(goal.target - progress.forecast)}`}
              </p>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
