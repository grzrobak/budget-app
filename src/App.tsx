import { useEffect, useState } from 'react'
import { repository } from './data'
import { formatPLN } from './domain/money'
import { paidProgress, yearSummary, type MonthSummary, type PaidProgress, type YearSummary } from './domain/summary'

const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru']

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

export default function App() {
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
    <main className="app">
      <h1>Budżet {year}</h1>
      {error && <p role="alert">Błąd odczytu danych: {error}</p>}
      {!preview && !error && <p>Wczytywanie…</p>}
      {preview && (
        <>
          <p>
            {MONTHS[month - 1]}: zapłacone {preview.progress.paid.count} ({formatPLN(preview.progress.paid.amount)}),
            niezapłacone {preview.progress.unpaid.count} ({formatPLN(preview.progress.unpaid.amount)})
          </p>
          <div className="table-scroll">
            <table className="summary">
              <thead>
                <tr>
                  <th />
                  {MONTHS.map((m) => (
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
                      <td key={i}>{formatPLN(s[key])}</td>
                    ))}
                    <td>{formatPLN(preview.year.total[key])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  )
}
