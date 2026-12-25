import { useState, type FormEvent, type ReactNode } from 'react'
import type { AccountInput, SnapshotInput, WithdrawalInput } from '../../data'
import { accountBalanceAt } from '../../domain/accounts'
import { answersOf, applyAnswers, canForecast, latestSnapshot } from '../../domain/accountSetup'
import { formatPLN, formatZl, parsePLN, toInputValue } from '../../domain/money'
import { MONTH_NAMES } from '../../domain/monthView'
import type { Account, AccountType, Category, Entry, Id, Month, Snapshot, Withdrawal } from '../../domain/types'
import Sheet from '../Sheet'
import AccountStatus from './AccountStatus'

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

type View = 'main' | 'bank' | 'withdrawal' | 'setup'

/**
 * Panel konta. Widok główny pokazuje stan i jeden główny przycisk; każdy formularz ma osobny widok
 * z „Anuluj” i „Zapisz” w nagłówku, więc klawiatura ich nie zasłania.
 */
export default function AccountPanel(props: Props) {
  const { account, year, defaultMonth, entries, snapshots, withdrawals, onClose } = props
  const [view, setView] = useState<View>('main')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const accountSnapshots = snapshots
    .filter((s) => s.accountId === account.id && s.year === year)
    .sort((a, b) => b.month - a.month)
  const accountWithdrawals = withdrawals
    .filter((w) => w.accountId === account.id && w.year === year)
    .sort((a, b) => b.month - a.month)

  const open = (next: View) => {
    setMessage(null)
    setError(null)
    setView(next)
  }
  const done = (text: string) => {
    setMessage(text)
    setView('main')
  }
  const remove = (action: () => Promise<void>) => {
    setMessage(null)
    action().catch((e: unknown) => setError(String(e)))
  }

  if (view === 'bank') return <BankForm {...props} onCancel={() => open('main')} onDone={done} />
  if (view === 'withdrawal') return <WithdrawalForm {...props} onCancel={() => open('main')} onDone={done} />
  if (view === 'setup') return <SetupForm {...props} onCancel={() => open('main')} onDone={done} />

  return (
    <Sheet
      key="main"
      title={account.name}
      onClose={onClose}
      actions={
        <button type="button" onClick={onClose}>
          Zamknij
        </button>
      }
    >
      <p className="positive" aria-live="polite">
        {message}
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <AccountStatus
        account={account}
        asOf={{ year, month: defaultMonth }}
        data={{ entries, snapshots, withdrawals }}
        snapshots={snapshots}
      />
      <div className="account-actions">
        <button type="button" className="primary" onClick={() => open('bank')}>
          Wpisz stan z banku
        </button>
        {account.type === 'savings' && (
          <button type="button" onClick={() => open('withdrawal')}>
            Dodaj wydatek z oszczędności
          </button>
        )}
        <button type="button" onClick={() => open('setup')}>
          {account.type === 'other' ? 'Ustawienia' : canForecast(account) ? 'Ustawienia prognozy' : 'Uzupełnij prognozę'}
        </button>
      </div>

      {accountSnapshots.length > 0 && (
        <details className="account-history">
          <summary>Stany z banku w {year} ({accountSnapshots.length})</summary>
          <ul className="plain">
            {accountSnapshots.map((s) => (
              <li key={s.id}>
                <span>{MONTH_NAMES[s.month - 1]}</span>
                <strong>{formatZl(s.value)}</strong>
                <button type="button" className="link" onClick={() => remove(() => props.onDeleteSnapshot(s.id))}>
                  usuń
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {accountWithdrawals.length > 0 && (
        <details className="account-history">
          <summary>Wydatki z oszczędności w {year} ({accountWithdrawals.length})</summary>
          <ul className="plain">
            {accountWithdrawals.map((w) => (
              <li key={w.id}>
                <span>
                  {MONTH_NAMES[w.month - 1]}
                  {w.note && ` · ${w.note}`}
                </span>
                <strong>{formatZl(w.amount)}</strong>
                <button type="button" className="link" onClick={() => remove(() => props.onDeleteWithdrawal(w.id))}>
                  usuń
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Sheet>
  )
}

type FormProps = Props & { onCancel: () => void; onDone: (message: string) => void }

/** Wspólna rama formularza: „Anuluj” i „Zapisz” u góry, błąd zapisu pod nagłówkiem. */
function FormSheet({
  title,
  canSave,
  onSave,
  onCancel,
  onClose,
  children,
}: {
  title: string
  canSave: boolean
  onSave: () => Promise<void>
  onCancel: () => void
  onClose: () => void
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!canSave || busy) return
    setBusy(true)
    setError(null)
    try {
      await onSave()
    } catch (err) {
      setError(String(err))
      setBusy(false)
    }
  }
  return (
    <Sheet
      key={title}
      title={title}
      onClose={onClose}
      header={
        <div className="edit-header">
          <button type="button" className="link" onClick={onCancel}>
            Anuluj
          </button>
          <div className="edit-title">
            <h2>{title}</h2>
          </div>
          <button type="submit" form="account-form" className="primary" disabled={!canSave || busy}>
            Zapisz
          </button>
        </div>
      }
    >
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <form id="account-form" className="form" onSubmit={(e) => void submit(e)}>
        {children}
      </form>
    </Sheet>
  )
}

function AmountField({
  label,
  value,
  onChange,
  autoFocus,
}: {
  label: string
  value: string
  onChange: (text: string) => void
  autoFocus?: boolean
}) {
  const invalid = value !== '' && parsePLN(value) === null
  return (
    <label className="field">
      <span>{label}</span>
      <input
        inputMode="decimal"
        autoComplete="off"
        data-autofocus={autoFocus || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid}
      />
      {invalid && <small className="error">Wpisz kwotę, np. 1200 albo 1200,50</small>}
    </label>
  )
}

function MonthField({ value, onChange }: { value: Month; onChange: (month: Month) => void }) {
  return (
    <label className="field">
      <span>Miesiąc</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {MONTHS.map((m) => (
          <option key={m} value={m}>
            {MONTH_NAMES[m - 1]}
          </option>
        ))}
      </select>
    </label>
  )
}

function BankForm({ account, year, defaultMonth, entries, snapshots, withdrawals, onSaveSnapshot, onClose, onCancel, onDone }: FormProps) {
  const [month, setMonth] = useState<Month>(defaultMonth)
  const [text, setText] = useState('')
  const value = parsePLN(text)

  // Porównanie z prognozą BEZ stanu wpisanego już w tym miesiącu; bez ustawień albo wcześniejszego stanu nie ma czego porównać.
  const others = snapshots.filter((s) => !(s.accountId === account.id && s.year === year && s.month === month))
  const comparable = canForecast(account) && latestSnapshot(others, account.id, { year, month }) !== null
  const forecast = accountBalanceAt(account, { year, month }, { entries, snapshots: others, withdrawals })
  const difference = value === null ? 0 : value - forecast

  return (
    <FormSheet
      title="Stan z banku"
      canSave={value !== null}
      onCancel={onCancel}
      onClose={onClose}
      onSave={async () => {
        await onSaveSnapshot({ accountId: account.id, year, month, value: value! })
        onDone(`✓ Zapisano stan: ${MONTH_NAMES[month - 1]} ${year}`)
      }}
    >
      <AmountField
        label={account.type === 'loan' ? 'Ile zostało do spłaty' : 'Ile jest na koncie'}
        value={text}
        onChange={setText}
        autoFocus
      />
      <MonthField value={month} onChange={setMonth} />
      {comparable && value !== null && (
        <p className="hint">
          {difference === 0
            ? 'Zgadza się z prognozą.'
            : `To o ${formatPLN(Math.abs(difference))} ${difference > 0 ? 'więcej' : 'mniej'} niż w prognozie (${formatPLN(forecast)}).`}
        </p>
      )}
    </FormSheet>
  )
}

function WithdrawalForm({ account, year, defaultMonth, onSaveWithdrawal, onClose, onCancel, onDone }: FormProps) {
  const [month, setMonth] = useState<Month>(defaultMonth)
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const value = parsePLN(text)
  return (
    <FormSheet
      title="Wydatek z oszczędności"
      canSave={value !== null}
      onCancel={onCancel}
      onClose={onClose}
      onSave={async () => {
        await onSaveWithdrawal({ accountId: account.id, year, month, amount: value!, note: note.trim() })
        onDone('✓ Zapisano wydatek')
      }}
    >
      <AmountField label="Kwota" value={text} onChange={setText} autoFocus />
      <label className="field">
        <span>Na co</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <MonthField value={month} onChange={setMonth} />
    </FormSheet>
  )
}

function SetupForm({ account, categories, onSaveAccount, onClose, onCancel, onDone }: FormProps) {
  const initial = answersOf(account)
  const [type, setType] = useState<AccountType>(account.type)
  const [monthlyText, setMonthlyText] = useState(initial.monthly === 0 ? '' : toInputValue(initial.monthly))
  const [categoryId, setCategoryId] = useState<Id | ''>(initial.categoryId ?? '')
  const monthly = monthlyText.trim() === '' ? 0 : parsePLN(monthlyText)

  // Najpierw pozycje rozliczane jako oszczędności (tam zwykle są nadpłaty i wpłaty), potem reszta.
  const options = categories
    .filter((c) => c.id === categoryId || (c.kind === 'expense' && !c.archived))
    .sort((a, b) => {
      const rank = (c: Category) => (c.kind === 'expense' && c.accounting === 'savings' ? 0 : 1)
      return rank(a) - rank(b) || a.name.localeCompare(b.name, 'pl')
    })
  const alsoCounted =
    type === account.type
      ? account.flows.slice(1).flatMap((f) => categories.find((c) => c.id === f.categoryId && c.id !== categoryId)?.name ?? [])
      : []

  const changeType = (next: AccountType) => {
    setType(next)
    // Odpowiedzi dla kredytu nie pasują do oszczędności i odwrotnie.
    const keep = next === account.type
    setMonthlyText(keep && initial.monthly !== 0 ? toInputValue(initial.monthly) : '')
    setCategoryId(keep ? (initial.categoryId ?? '') : '')
  }

  return (
    <FormSheet
      title="Prognoza"
      canSave={monthly !== null}
      onCancel={onCancel}
      onClose={onClose}
      onSave={async () => {
        await onSaveAccount({
          id: account.id,
          name: account.name,
          ...applyAnswers(account, type, { monthly: monthly!, categoryId: categoryId || null }),
        })
        onDone('✓ Zapisano ustawienia')
      }}
    >
      {type === 'loan' && (
        <>
          <AmountField label="Ile kapitału spłacasz w racie?" value={monthlyText} onChange={setMonthlyText} />
          <p className="hint">Sam kapitał, bez odsetek. Znajdziesz go w harmonogramie spłat.</p>
        </>
      )}
      {type !== 'other' && (
        <label className="field">
          <span>{type === 'loan' ? 'Która pozycja to nadpłata?' : 'Która pozycja to wpłata?'}</span>
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">{type === 'loan' ? 'nie nadpłacam' : 'żadna'}</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {alsoCounted.length > 0 && <p className="hint">Liczą się też: {alsoCounted.join(', ')}.</p>}
      {type === 'savings' && account.type === 'savings' && initial.monthly !== 0 && (
        <AmountField label="Ile dochodzi co miesiąc poza budżetem?" value={monthlyText} onChange={setMonthlyText} />
      )}
      <label className="field">
        <span>Co to za konto?</span>
        <select value={type} onChange={(e) => changeType(e.target.value as AccountType)}>
          {(['loan', 'savings', 'other'] as const).map((t) => (
            <option key={t} value={t}>
              {TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </label>
    </FormSheet>
  )
}
