import { useEffect, useState } from 'react'
import { repository } from '../../data'
import { BackupError, getLastBackupAt, parseBackup } from '../../data/backup'
import type { BackupData } from '../../data/repository'
import { pluralPl } from '../../domain/monthView'
import { downloadBackup } from '../backupActions'
import { isStoragePersisted } from '../storage'

const formatDateTime = (ms: number) =>
  new Date(ms).toLocaleString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

const counts = (d: Pick<BackupData, 'categories' | 'entries' | 'monthBudgets'>) =>
  `${d.categories.length} ${pluralPl(d.categories.length, 'kategoria', 'kategorie', 'kategorii')}, ` +
  `${d.entries.length} ${pluralPl(d.entries.length, 'wpis', 'wpisy', 'wpisów')}, ` +
  `${d.monthBudgets.length} ${pluralPl(d.monthBudgets.length, 'budżet', 'budżety', 'budżetów')}`

interface Pending {
  fileName: string
  data: BackupData
  current: BackupData
}

export default function BackupSection() {
  const [lastBackup, setLastBackup] = useState(getLastBackupAt)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [backupFirst, setBackupFirst] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    void isStoragePersisted().then(setPersisted)
  }, [])

  async function exportNow() {
    setBusy(true)
    try {
      await downloadBackup()
      setLastBackup(getLastBackupAt())
      setMessage({ kind: 'ok', text: 'Kopia zapasowa została pobrana.' })
    } catch (e) {
      setMessage({ kind: 'error', text: `Nie udało się utworzyć kopii: ${String(e)}` })
    } finally {
      setBusy(false)
    }
  }

  async function pickFile(file: File) {
    setMessage(null)
    setPending(null)
    try {
      let json: unknown
      try {
        json = JSON.parse(await file.text())
      } catch {
        throw new BackupError('Plik nie jest poprawnym plikiem JSON.')
      }
      const data = parseBackup(json)
      setPending({ fileName: file.name, data, current: await repository.exportAll() })
      setBackupFirst(true)
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof BackupError ? e.message : `Nie udało się odczytać pliku: ${String(e)}` })
    }
  }

  async function restore() {
    if (!pending) return
    setBusy(true)
    try {
      if (backupFirst) {
        await downloadBackup()
        setLastBackup(getLastBackupAt())
      }
      await repository.importAll(pending.data)
      setPending(null)
      setMessage({ kind: 'ok', text: `Przywrócono dane z kopii: ${counts(pending.data)}.` })
    } catch (e) {
      setMessage({ kind: 'error', text: `Nie udało się przywrócić kopii (dane bez zmian): ${String(e)}` })
    } finally {
      setBusy(false)
    }
  }

  const hasCurrentData = pending && (pending.current.categories.length > 0 || pending.current.entries.length > 0)

  return (
    <section className="backup">
      <h3>Kopia zapasowa</h3>
      <p className="hint">
        Dane są zapisane tylko w tej przeglądarce. Ostatnia kopia:{' '}
        <strong>{lastBackup === null ? 'nigdy' : formatDateTime(lastBackup)}</strong>.
        {persisted === false && ' Przeglądarka nie zagwarantowała trwałego zapisu – regularne kopie są tym ważniejsze.'}
        {persisted === true && ' Trwały zapis w przeglądarce: włączony.'}
      </p>
      <div className="backup-actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void exportNow()}>
          Pobierz kopię (JSON)
        </button>
        <label className="file-button">
          Przywróć z kopii…
          <input
            type="file"
            accept="application/json,.json"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void pickFile(file)
            }}
          />
        </label>
      </div>

      {pending && (
        <div className="confirm-panel" role="alertdialog" aria-label="Potwierdź przywrócenie kopii">
          <p>
            <strong>Przywrócić dane z pliku „{pending.fileName}”?</strong>
          </p>
          <p>
            W pliku: {counts(pending.data)}
            {pending.data.exportedAt && <> (kopia z {formatDateTime(Date.parse(pending.data.exportedAt))})</>}.
          </p>
          <p className="warning">
            Wszystkie obecne dane zostaną zastąpione: {counts(pending.current)}. Tego nie można cofnąć.
          </p>
          {hasCurrentData && (
            <label className="checkbox">
              <input type="checkbox" checked={backupFirst} onChange={(e) => setBackupFirst(e.target.checked)} />
              Najpierw pobierz kopię obecnych danych
            </label>
          )}
          <div className="confirm-actions">
            <button type="button" onClick={() => setPending(null)} disabled={busy}>
              Anuluj
            </button>
            <button type="button" className="danger" onClick={() => void restore()} disabled={busy}>
              Zastąp wszystkie dane
            </button>
          </div>
        </div>
      )}

      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={message.kind === 'error' ? 'error' : 'success'}>
          {message.text}
        </p>
      )}
    </section>
  )
}
