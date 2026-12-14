import { useState } from 'react'
import { BACKUP_REMINDER_DAYS, backupReminderDue, getLastBackupAt } from '../../data/backup'
import { downloadBackup } from '../backupActions'

/** Przypomnienie o kopii zapasowej, gdy ostatnia jest starsza niż 30 dni (albo nie było żadnej). */
export default function BackupReminder({ hasData }: { hasData: boolean }) {
  const [last, setLast] = useState(getLastBackupAt)
  const [error, setError] = useState<string | null>(null)
  if (!backupReminderDue(last, Date.now(), hasData)) return null

  return (
    <div className="warning backup-reminder" role="status">
      <p>
        {last === null
          ? 'Nie masz jeszcze kopii zapasowej. Dane są zapisane tylko w tej przeglądarce.'
          : `Ostatnia kopia zapasowa ma ponad ${BACKUP_REMINDER_DAYS} dni.`}
      </p>
      <button
        type="button"
        onClick={() =>
          void downloadBackup().then(
            () => setLast(getLastBackupAt()),
            (e: unknown) => setError(String(e)),
          )
        }
      >
        Pobierz kopię teraz
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  )
}
