import { useEffect, useState, type FormEvent } from 'react'
import { repository } from '../../data'
import { parsePLN, toInputValue } from '../../domain/money'
import SyncSection from './SyncSection'

/** Ustawienia aplikacji: bezpieczny zapas nadwyżki i synchronizacja. */
export default function SettingsScreen() {
  const [text, setText] = useState('')
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    repository
      .getSettings()
      .then((settings) => {
        if (!cancelled) setText(toInputValue(settings.safetyBuffer))
      })
      .catch((e: unknown) => setError(String(e)))
    return () => {
      cancelled = true
    }
  }, [])

  const parsed = parsePLN(text)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (parsed === null) return
    setSaved(null)
    try {
      await repository.saveSettings({ safetyBuffer: parsed })
      setSaved('Zapisano bezpieczny zapas.')
    } catch (err) {
      setError(String(err))
    }
  }

  return (
    <section className="settings">
      <h2>Ustawienia</h2>

      <section className="buffer-setting">
        <h3>Bezpieczny zapas</h3>
        <p className="hint">
          Minimalna nadwyżka, jaką chcesz zostawić w miesiącu na drobne, niespodziewane wydatki (domyślnie 2 500 zł).
        </p>
        <form className="form" onSubmit={(e) => void save(e)}>
          <label className="field">
            <span>Kwota</span>
            <input
              inputMode="decimal"
              autoComplete="off"
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setSaved(null)
              }}
              aria-invalid={text !== '' && parsed === null}
            />
          </label>
          <button type="submit" className="primary" disabled={parsed === null}>
            Zapisz
          </button>
        </form>
        {saved && <p className="positive">{saved}</p>}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </section>

      <SyncSection />
    </section>
  )
}
