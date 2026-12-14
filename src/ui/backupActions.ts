import { repository } from '../data'
import { setLastBackupAt } from '../data/backup'
import { backupFileName, downloadJson } from './download'

/** Pobiera kopię zapasową całej bazy i zapamiętuje datę ostatniej kopii. */
export async function downloadBackup(): Promise<void> {
  const data = await repository.exportAll()
  downloadJson(backupFileName(), data)
  setLastBackupAt(Date.now())
}
