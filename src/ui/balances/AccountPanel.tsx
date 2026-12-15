import { useMemo, useState, type FormEvent } from 'react'
import type { AccountInput, SnapshotInput, WithdrawalInput } from '../../data'
import { accountBalanceAt } from '../../domain/accounts'
import { formatPLN, parsePLN, toInputValue } from '../../domain/money'
import { MONTH_NAMES } from '../../domain/monthView'
import type { Account, AccountType, Category, Entry, Id, Month, Snapshot, Withdrawal } from '../../domain/types'
import Sheet from '../Sheet'

const TYPE_LABELS: Record<AccountType, string> = { loan: 'kredyt', savings: 'oszczędności', other: 'inne' }
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)

interface Props {
  account: Account
  year: number
  /** Miesiąc podpowiedziany w formularzach (bieżący albo grudzień). */
  defaultMonth: Month
  categories: readonly Category[]
  /** Wpisy z tego i poprzedniego roku – do prognozy salda. */
  entries: readonly Pick<Entry, 'categoryId' | 'year' | 'month' | 'amount'>[]
  snapshots: readonly Snapshot[]
  withdrawals: readonly Withdrawal[]
  onSaveAccount: (input: AccountInput) => Promise<Account>
  onSaveSnapshot: (input: SnapshotInput) => Promise<Snapshot>
  onDeleteSnapshot: (id: Id) => Promise<void>
  onSaveWithdrawal: (input: WithdrawalInput) => Promise<Withdrawal>
  onDeleteWithdrawal: (id: Id) => Promise<void>
  onClose: () => void
}

/**
 * Panel konta: stan z banku (Snapshot) z różnicą do prognozy, wydatek z oszczędności (Withdrawal)
 * z listą wypłat roku oraz ustawienia konta (typ, przepływy, stała zmiana miesięczna).
 */
export default function AccountPanel({
  account,
  year,
  defaultMonth,
  categories,
  entries,
  snapshots,
  withdrawals,
  onSaveAccount,
  onSaveSnapshot,
  onDeleteSnapshot,
  onSaveWithdrawal,
  onDeleteWithdrawal,
  onClose,
}: Props) {
  // Stan z banku
  const [snapshotMonth, setSnapshotMonth] = useState<Month>(defaultMonth)
  const [snapshotText, setSnapshotText] = useState('')
  // Wydatek z oszczędności
  const [withdrawalMonth, setWithdrawalMonth] = useState<Month>(defaultMonth)
  const [withdrawalText, setWithdrawalText] = useState('')
  const [withdrawalNote, setWithdrawalNote] = useState('')
  // Ustawienia konta
  const [type, setType] = useState<AccountType>(account.type)
  const [deltaText, setDeltaText] = useState(toInputValue(account.monthlyDelta))
  const [flows, setFlows] = useState(account.flows)

  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const snapshotValue = parsePLN(snapshotText)
  const withdrawalValue = parsePLN(withdrawalText)
  const monthlyDelta = parsePLN(deltaText)

  /** Prognoza na wybrany miesiąc BEZ istniejącego stanu z tego miesiąca – do porównania z bankiem. */
  const forecast = useMemo(
    () =>
      accountBalanceAt(
        account,
        { year, month: snapshotMonth },
        {
          entries,
          snapshots: snapshots.filter(
            (s) => !(s.accountId === account.id && s.year === year && s.month === snapshotMonth),
          ),
          withdrawals,
        },
      ),
    [account, year, snapshotMonth, entries, snapshots, withdrawals],
  )
  const difference = snapshotValue === null ? null : snapshotValue - forecast

  const accountSnapshots = snapshots
    .filter((s) => s.accountId === account.id && s.year === year)
    .sort((a, b) => a.month - b.month)
  const accountWithdrawals = withdrawals
    .filter((w) => w.accountId === account.id && w.year === year)
    .sort((a, b) => a.month - b.month)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await action()
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  const saveSnapshot = (e: FormEvent) => {
    e.preventDefault()
    if (snapshotValue === null) return
    void run(async () => {
      await onSaveSnapshot({ accountId: account.id, year, month: snapshotMonth, value: snapshotValue })
      setSnapshotText('')
      setMessage(`Zapisano stan konta: ${MONTH_NAMES[snapshotMonth - 1]} ${year}.`)
    })
  }

  const saveWithdrawal = (e: FormEvent) => {
    e.preventDefault()
    if (withdrawalValue === null) return
    void run(async () => {
      await onSaveWithdrawal({
        accountId: account.id,
        year,
        month: withdrawalMonth,
        amount: withdrawalValue,
        note: withdrawalNote.trim(),
      })
      setWithdrawalText('')
      setWithdrawalNote('')
      setMessage('Zapisano wydatek z oszczędności.')
    })
  }

  const saveAccount = (e: FormEvent) => {
    e.preventDefault()
    if (monthlyDelta === null) return
    void run(async () => {
      const saved = await onSaveAccount({
        id: account.id,
        name: account.name,
        type,
        flows,
        monthlyDelta,
      })
      setType(saved.type)
      setFlows(saved.flows)
      setDeltaText(toInputValue(saved.monthlyDelta))
      setMessage('Zapisano ustawienia konta.')
    })
  }

  return (
    <Sheet
      title={account.name}
      onClose={onClose}
      actions={
        <button type="button" onClick={onClose}>
          Zamknij
        </button>
      }
    >
      {message && <p className="positive">{message}</p>}
      {error && <p role="alert" className="error">{error}</p>}

      <section className="account-panel-section">
        <h3>Wpisz stan z banku</h3>
        <form className="form" onSubmit={saveSnapshot}>
          <div className="inline-fields">
            <label className="field">
              <span>Miesiąc</span>
              <select value={snapshotMonth} onChange={(e) => setSnapshotMonth(Number(e.target.value))}>
                {MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {MONTH_NAMES[m - 1]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Saldo z banku</span>
              <input
                inputMode="decimal"
                autoComplete="off"
                value={snapshotText}
                onChange={(e) => setSnapshotText(e.target.value)}
                aria-invalid={snapshotText !== '' && snapshotValue === null}
              />
            </label>
          </div>
          <p className="hint">
            Prognoza na {MONTH_NAMES[snapshotMonth - 1]}: <strong>{formatPLN(forecast)}</strong>
            {difference !== null && (
              <>
                {' · '}różnica:{' '}
                <strong className={difference >= 0 ? 'positive' : 'negative'}>{formatPLN(difference)}</strong>
              </>
            )}
          </p>
          <button type="submit" className="primary" disabled={busy || snapshotValue === null}>
            Zapisz stan
          </button>
        </form>
        {accountSnapshots.length > 0 && (
          <ul className="plain compact-list">
            {accountSnapshots.map((s) => (
              <li key={s.id}>
                {MONTH_NAMES[s.month - 1]}: <strong>{formatPLN(s.value)}</strong>
                <button type="button" className="link" disabled={busy} onClick={() => void run(() => onDeleteSnapshot(s.id))}>
                  usuń
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {account.type === 'savings' && (
        <section className="account-panel-section">
          <h3>Wydatek z oszczędności</h3>
          <form className="form" onSubmit={saveWithdrawal}>
            <div className="inline-fields">
              <label className="field">
                <span>Miesiąc</span>
                <select value={withdrawalMonth} onChange={(e) => setWithdrawalMonth(Number(e.target.value))}>
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>
                      {MONTH_NAMES[m - 1]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Kwota</span>
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  value={withdrawalText}
                  onChange={(e) => setWithdrawalText(e.target.value)}
                  aria-invalid={withdrawalText !== '' && withdrawalValue === null}
                />
              </label>
            </div>
            <label className="field">
              <span>Notatka</span>
              <input value={withdrawalNote} onChange={(e) => setWithdrawalNote(e.target.value)} />
            </label>
            <button type="submit" className="primary" disabled={busy || withdrawalValue === null}>
              Zapisz wydatek
            </button>
          </form>
          {accountWithdrawals.length > 0 && (
            <ul className="plain compact-list">
              {accountWithdrawals.map((w) => (
                <li key={w.id}>
                  {MONTH_NAMES[w.month - 1]}: <strong>{formatPLN(w.amount)}</strong>
                  {w.note && ` – ${w.note}`}
                  <button type="button" className="link" disabled={busy} onClick={() => void run(() => onDeleteWithdrawal(w.id))}>
                    usuń
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="account-panel-section">
        <h3>Ustawienia konta</h3>
        <form className="form" onSubmit={saveAccount}>
          <label className="field">
            <span>Typ</span>
            <select value={type} onChange={(e) => setType(e.target.value as AccountType)}>
              {(['loan', 'savings', 'other'] as const).map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Stała zmiana miesięczna (np. −kapitał raty)</span>
            <input
              inputMode="decimal"
              autoComplete="off"
              value={deltaText}
              onChange={(e) => setDeltaText(e.target.value)}
              aria-invalid={deltaText !== '' && monthlyDelta === null}
            />
          </label>
          <div className="account-flows">
            <span>Przepływy:</span>
            {flows.map((flow, i) => (
              <span key={i} className="account-flow">
                <select
                  aria-label={`Kategoria przepływu ${i + 1}`}
                  value={flow.categoryId}
                  onChange={(e) =>
                    setFlows((prev) => prev.map((f, j) => (j === i ? { ...f, categoryId: e.target.value } : f)))
                  }
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {' × '}
                <select
                  aria-label={`Mnożnik przepływu ${i + 1}`}
                  value={flow.factor}
                  onChange={(e) =>
                    setFlows((prev) => prev.map((f, j) => (j === i ? { ...f, factor: Number(e.target.value) } : f)))
                  }
                >
                  <option value={1}>+1</option>
                  <option value={-1}>−1</option>
                </select>
                <button type="button" className="link" onClick={() => setFlows((prev) => prev.filter((_, j) => j !== i))}>
                  usuń
                </button>
              </span>
            ))}
            <button
              type="button"
              className="link"
              disabled={categories.length === 0}
              onClick={() => {
                const used = new Set(flows.map((f) => f.categoryId))
                const category = categories.find((c) => !used.has(c.id))
                if (category) setFlows((prev) => [...prev, { categoryId: category.id, factor: 1 }])
              }}
            >
              Dodaj przepływ
            </button>
          </div>
          <p className="hint">
            Podpowiedź: wpłaty na oszczędności → konto oszczędności ×+1, nadpłata kredytu → konto kredytu ×−1,
            rata kredytu → stała zmiana miesięczna ok. −kapitał.
          </p>
          <button type="submit" className="primary" disabled={busy || monthlyDelta === null}>
            Zapisz ustawienia
          </button>
        </form>
      </section>
    </Sheet>
  )
}
