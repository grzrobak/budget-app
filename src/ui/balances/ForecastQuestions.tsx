import { useId, useState } from 'react'
import { answersOf, applyAnswers, type ForecastSettings } from '../../domain/accountSetup'
import { parsePLN, toInputValue } from '../../domain/money'
import type { AccountType, Accounting, Id } from '../../domain/types'

export const TYPE_LABELS: Record<AccountType, string> = { loan: 'kredyt', savings: 'oszczędności', other: 'inne' }

/** Pozycja do wyboru jako nadpłata albo wpłata. */
export interface PaymentOption {
  id: Id
  name: string
  accounting: Accounting | null
}

interface Props {
  /** Ustawienia początkowe; późniejsze zmiany właściciela nie nadpisują odpowiedzi użytkownika. */
  settings: ForecastSettings
  options: readonly PaymentOption[]
  /** Nowe ustawienia po każdej odpowiedzi; `null`, gdy wpisana kwota jest niepoprawna. */
  onChange: (settings: ForecastSettings | null) => void
}

/**
 * Pytania, z których powstaje prognoza konta – wspólne dla ekranu Cele i podglądu importu.
 * Znaki i mnożniki wynikają z rodzaju konta, użytkownik ich nie widzi.
 */
export default function ForecastQuestions({ settings, options, onChange }: Props) {
  const [initial] = useState(settings)
  const first = answersOf(initial)
  const firstText = first.monthly === 0 ? '' : toInputValue(first.monthly)
  const [type, setType] = useState<AccountType>(initial.type)
  const [text, setText] = useState(firstText)
  const [categoryId, setCategoryId] = useState<Id | ''>(first.categoryId ?? '')
  const errorId = useId()

  const parse = (value: string) => (value.trim() === '' ? 0 : parsePLN(value))
  const invalid = parse(text) === null

  function answer(next: { type?: AccountType; text?: string; categoryId?: Id | '' }) {
    const nextType = next.type ?? type
    const nextText = next.text ?? text
    const nextCategory = next.categoryId ?? categoryId
    setType(nextType)
    setText(nextText)
    setCategoryId(nextCategory)
    const monthly = parse(nextText)
    onChange(monthly === null ? null : applyAnswers(initial, nextType, { monthly, categoryId: nextCategory || null }))
  }

  // Odpowiedzi dla kredytu nie pasują do oszczędności i odwrotnie.
  const changeType = (next: AccountType) =>
    answer(
      next === initial.type
        ? { type: next, text: firstText, categoryId: first.categoryId ?? '' }
        : { type: next, text: '', categoryId: '' },
    )

  // Najpierw pozycje rozliczane jako oszczędności (tam zwykle są nadpłaty i wpłaty), potem reszta.
  const rank = (o: PaymentOption) => (o.accounting === 'savings' ? 0 : 1)
  const sorted = [...options].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'pl'))
  const alsoCounted =
    type === initial.type
      ? initial.flows
          .slice(1)
          .filter((f) => f.categoryId !== categoryId)
          .flatMap((f) => options.find((o) => o.id === f.categoryId)?.name ?? [])
      : []
  const asksMonthly = type === 'loan' || (type === 'savings' && initial.type === 'savings' && first.monthly !== 0)

  return (
    <div className="form">
      {asksMonthly && (
        <label className="field">
          <span>{type === 'loan' ? 'Ile kapitału spłacasz w racie?' : 'Ile dochodzi co miesiąc poza budżetem?'}</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            value={text}
            onChange={(e) => answer({ text: e.target.value })}
            aria-invalid={invalid}
            aria-describedby={errorId}
          />
          <small id={errorId} className={invalid ? 'error' : 'hint'}>
            {invalid
              ? 'Wpisz kwotę, np. 1200 albo 1200,50'
              : type === 'loan' && 'Sam kapitał, bez odsetek. Znajdziesz go w harmonogramie spłat.'}
          </small>
        </label>
      )}
      {type !== 'other' && (
        <label className="field">
          <span>{type === 'loan' ? 'Która pozycja to nadpłata?' : 'Która pozycja to wpłata?'}</span>
          <select value={categoryId} onChange={(e) => answer({ categoryId: e.target.value })}>
            <option value="">{type === 'loan' ? 'nie nadpłacam' : 'żadna'}</option>
            {sorted.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {alsoCounted.length > 0 && <p className="hint">Liczą się też: {alsoCounted.join(', ')}.</p>}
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
    </div>
  )
}
