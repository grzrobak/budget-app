import { useEffect, useState } from 'react'
import { repository } from '../data'
import { formatPLN } from '../domain/money'
import { paidProgress, yearSummary, type MonthSummary, type PaidProgress, type YearSummary } from '../domain/summary'
import { MONTHS_SHORT } from './months'

const ROWS: [keyof MonthSummary, string][] = [
  ['koszty', 'Koszty'],
  ['kosztyBezOszczedzania', 'Koszty bez oszczędzania'],
  ['dochod', 'Dochód'],
  ['zostaje', 'Zostaje'],
  ['budzet', 'Budżet'],
  ['nadwyzka', 'Nadwyżka'],
]

interface Preview {
  year: YearSummary
  progress: PaidProgress
}

export default function YearPreview() {
  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([repository.listCategories(), repository.listEntries(year), repository.listMonthBudgets(year)])
      .then(([categories, entries, budgets]) =>
        setPreview({
          year: yearSummary(year, entries, categories, budgets),
          progress: paidProgress(
            entries.filter((e) => e.month === month),
            categories,
          ),
        }),
      )
      .catch((e: unknown) => setError(String(e)))
  }, [year, month])

  return (
    <section>
      <h2>Rok {year}</h2>
      {error && <p role="alert">Błąd odczytu danych: {error}</p>}
      {!preview && !error && <p>Wczytywanie…</p>}
      {preview && (
        <>
          <p>
            {MONTHS_SHORT[month - 1]}: zapłacone {preview.progress.paid.count} ({formatPLN(preview.progress.paid.amount)}),
            niezapłacone {preview.progress.unpaid.count} ({formatPLN(preview.progress.unpaid.amount)})
          </p>
          <div className="table-scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th />
                  {MONTHS_SHORT.map((m) => (
                    <th key={m}>{m}</th>
                  ))}
                  <th>Razem</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map(([key, label]) => (
                  <tr key={key}>
                    <th scope="row">{label}</th>
                    {preview.year.months.map((s, i) => (
                      <td key={i} className="num">
                        {formatPLN(s[key])}
                      </td>
                    ))}
                    <td className="num">{formatPLN(preview.year.total[key])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
