import { formatPLN } from '../../domain/money'
import type { MonthSummary, PaidProgress } from '../../domain/summary'

export default function SummaryCard({ summary, progress }: { summary: MonthSummary; progress: PaidProgress }) {
  const total = progress.paid.count + progress.unpaid.count
  const percent = total === 0 ? 0 : Math.round((progress.paid.count / total) * 100)

  return (
    <section className="card summary-card" aria-label="Podsumowanie miesiąca">
      <dl className="stats">
        <div>
          <dt>Zostaje</dt>
          <dd>{formatPLN(summary.zostaje)}</dd>
        </div>
        <div>
          <dt>Budżet</dt>
          <dd>{formatPLN(summary.budzet)}</dd>
        </div>
        <div>
          <dt>Nadwyżka</dt>
          <dd className={summary.nadwyzka < 0 ? 'negative' : undefined}>{formatPLN(summary.nadwyzka)}</dd>
        </div>
      </dl>
      <div
        className="progress"
        role="progressbar"
        aria-label="Zapłacone wydatki"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={progress.paid.count}
      >
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>
      <p className="progress-label">
        Zapłacone {progress.paid.count} z {total} · {formatPLN(progress.paid.amount)} z{' '}
        {formatPLN(progress.paid.amount + progress.unpaid.amount)}
      </p>
    </section>
  )
}
