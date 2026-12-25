import { accountBalanceAt, type AccountData } from '../../domain/accounts'
import { canForecast, latestSnapshot } from '../../domain/accountSetup'
import { formatZl } from '../../domain/money'
import { MONTH_NAMES } from '../../domain/monthView'
import type { Account, Snapshot, YearMonth } from '../../domain/types'

const LABELS: Record<Account['type'], string> = { loan: 'Zostało do spłaty', savings: 'Odłożone', other: 'Stan' }

interface Props {
  account: Account
  asOf: YearMonth
  data: AccountData
  snapshots: readonly Snapshot[]
}

/** Stan konta w trzech wierszach: kwota, skąd pochodzi, prognoza na koniec roku (tylko gdy ma sens). */
export default function AccountStatus({ account, asOf, data, snapshots }: Props) {
  const last = latestSnapshot(snapshots, account.id, asOf)
  if (!last) return <p className="hint">Wpisz stan z banku, żeby zacząć.</p>
  const forecasting = canForecast(account)
  const exact = !forecasting || (last.year === asOf.year && last.month === asOf.month)
  const when = `${MONTH_NAMES[last.month - 1]} ${last.year}`
  return (
    <div className="account-status">
      <span>{LABELS[account.type]}</span>
      <strong>
        {exact ? '' : 'ok. '}
        {formatZl(accountBalanceAt(account, asOf, data))}
      </strong>
      <span>{exact ? `Stan z banku: ${when}` : `Policzone od stanu z banku: ${when}`}</span>
      {forecasting && !(exact && asOf.month === 12) && (
        <span className="account-forecast">
          Na koniec roku: ok. {formatZl(accountBalanceAt(account, { year: asOf.year, month: 12 }, data))}
        </span>
      )}
      {!forecasting && account.type !== 'other' && <span>Uzupełnij, żeby zobaczyć prognozę</span>}
    </div>
  )
}
