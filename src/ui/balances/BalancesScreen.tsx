import { useState, type FormEvent } from 'react'
import { accountBalanceAt, accountYearBalances, type AccountData } from '../../domain/accounts'
import { formatZl } from '../../domain/money'
import type { AccountType, Id } from '../../domain/types'
import { useYearData } from '../month/useYearData'
import Sparkline from '../Sparkline'
import GoalsSection from '../month/GoalsSection'
import AccountPanel from './AccountPanel'

const TYPE_LABELS: Record<AccountType, string> = { loan: 'kredyt', savings: 'oszczędności', other: 'inne' }

/** Ekran „Cele": cele roku, konta, ich saldo i prognoza, stan z banku, wypłaty z oszczędności, przepływy. */
export default function BalancesScreen() {
  const today = new Date()
  const currentYear = today.getFullYear()
  const currentMonth = today.getMonth() + 1
  const [year, setYear] = useState(currentYear)
  const {
    data,
    error,
    saveAccount,
    saveSnapshot,
    deleteSnapshot,
    saveWithdrawal,
    deleteWithdrawal,
  } = useYearData(year)
  const [openAccountId, setOpenAccountId] = useState<Id | null>(null)
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState<AccountType>('savings')

  const defaultMonth = year === currentYear ? currentMonth : 12
  const accountData: AccountData | null = data
    ? { entries: [...data.previousEntries, ...data.entries], snapshots: data.snapshots, withdrawals: data.withdrawals }
    : null
  const openAccount = data?.accounts.find((a) => a.id === openAccountId)

  async function addAccount(e: FormEvent) {
    e.preventDefault()
    if (!newName.trim()) return
    const saved = await saveAccount({ name: newName.trim(), type: newType, flows: [], monthlyDelta: 0 })
    setNewName('')
    setOpenAccountId(saved.id)
  }

  return (
    <section className="balances">
      <nav className="month-switcher year-switcher" aria-label="Wybór roku">
        <button type="button" onClick={() => setYear((y) => y - 1)} aria-label="Poprzedni rok">
          ←
        </button>
        <h2>{year}</h2>
        <button type="button" onClick={() => setYear((y) => y + 1)} aria-label="Następny rok">
          →
        </button>
      </nav>

      {error && (
        <p role="alert" className="error">
          Błąd: {error}
        </p>
      )}
      {!data && !error && <p>Wczytywanie…</p>}

      {data && accountData && (
        <>
          {data.goals.length === 0 ? (
            <p className="hint">Nie ma jeszcze celów na {year}. Ustawisz je w planie roku (Rok → Zaplanuj).</p>
          ) : (
            <GoalsSection
              goals={data.goals}
              categories={data.categories}
              accounts={data.accounts}
              entries={data.entries}
              previousEntries={data.previousEntries}
              snapshots={data.snapshots}
              withdrawals={data.withdrawals}
              year={year}
              month={defaultMonth}
            />
          )}
          <h3 className="section-heading">
            <span className="section-label">Salda</span>
          </h3>
          {data.accounts.length === 0 && <p className="hint">Brak kont.</p>}
          <ul className="account-list plain">
            {data.accounts.map((account) => {
              const asOf = { year, month: defaultMonth }
              const current = accountBalanceAt(account, asOf, accountData)
              const forecast = accountBalanceAt(account, { year, month: 12 }, accountData)
              const balances = accountYearBalances(account, year, accountData)
              return (
                <li key={account.id}>
                  <article className="card account-card">
                    <header className="account-head">
                      <strong>{account.name}</strong>
                      <span className="account-type">{TYPE_LABELS[account.type]}</span>
                    </header>
                    <p className="account-balance">{formatZl(current)}</p>
                    <Sparkline values={balances} label={`Saldo konta ${account.name} w ${year}`} />
                    <p className="hint">prognoza 31.12: {formatZl(forecast)}</p>
                    <button type="button" onClick={() => setOpenAccountId(account.id)}>
                      Stan, wypłaty, ustawienia
                    </button>
                  </article>
                </li>
              )
            })}
          </ul>

          <details className="add-account-toggle">
            <summary>+ Dodaj konto</summary>
          <form className="card add-account" onSubmit={(e) => void addAccount(e)}>
            <div className="inline-fields">
              <label className="field">
                <span>Nazwa</span>
                <input value={newName} onChange={(e) => setNewName(e.target.value)} autoComplete="off" />
              </label>
              <label className="field">
                <span>Typ</span>
                <select value={newType} onChange={(e) => setNewType(e.target.value as AccountType)}>
                  {(['savings', 'loan', 'other'] as const).map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button type="submit" className="primary">
              Dodaj konto
            </button>
          </form>
          </details>

          {openAccount && (
            <AccountPanel
              key={openAccount.id}
              account={openAccount}
              year={year}
              defaultMonth={defaultMonth}
              categories={data.categories}
              entries={accountData.entries}
              snapshots={data.snapshots}
              withdrawals={data.withdrawals}
              onSaveAccount={saveAccount}
              onSaveSnapshot={saveSnapshot}
              onDeleteSnapshot={deleteSnapshot}
              onSaveWithdrawal={saveWithdrawal}
              onDeleteWithdrawal={deleteWithdrawal}
              onClose={() => setOpenAccountId(null)}
            />
          )}
        </>
      )}
    </section>
  )
}
