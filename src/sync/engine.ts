import {
  SYNC_TABLES,
  emptySyncData,
  type BudgetRepository,
  type SyncData,
  type SyncRecord,
} from '../data/repository'
import { DriveConflictError, type DriveClient, type DriveFile } from './drive'
import { addStats, isSyncDataEmpty, mergeSyncData, zeroStats } from './merge'
import { SYNC_FILE_FORMAT, SYNC_FILE_NAME, SYNC_FILE_VERSION, TOMBSTONE_TTL_DAYS, type SyncSummary } from './types'

const DAY_MS = 24 * 60 * 60 * 1000

/** Błąd pliku synchronizacji (uszkodzony JSON, obcy format). */
export class SyncError extends Error {}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)

function checkRecord(record: unknown, table: string, index: number): SyncRecord {
  if (
    !isObject(record) ||
    typeof record.id !== 'string' ||
    !Number.isFinite(record.updatedAt) ||
    (record.deletedAt !== undefined && record.deletedAt !== null && !Number.isFinite(record.deletedAt))
  ) {
    throw new SyncError(`Plik synchronizacji: niepoprawny rekord ${index + 1} w tabeli „${table}”.`)
  }
  return record as SyncRecord
}

/**
 * Czyta plik synchronizacji. Pusta treść = brak danych (np. przerwane tworzenie pliku).
 * Format sprawdzany w całości, żeby uszkodzony plik nigdy nie nadpisał lokalnej bazy.
 */
export function parseSyncFile(content: string): SyncData {
  if (content.trim() === '') return emptySyncData()
  let json: unknown
  try {
    json = JSON.parse(content)
  } catch {
    throw new SyncError('Plik synchronizacji jest uszkodzony (niepoprawny JSON).')
  }
  if (!isObject(json) || json.format !== SYNC_FILE_FORMAT || json.version !== SYNC_FILE_VERSION) {
    throw new SyncError('To nie jest plik synchronizacji tej aplikacji.')
  }
  if (!isObject(json.records)) throw new SyncError('Plik synchronizacji nie zawiera danych.')
  const data = emptySyncData()
  for (const table of SYNC_TABLES) {
    const records = json.records[table]
    if (records === undefined) continue
    if (!Array.isArray(records)) throw new SyncError(`Plik synchronizacji: tabela „${table}” nie jest listą.`)
    data[table] = records.map((record, index) => checkRecord(record, table, index))
  }
  return data
}

/** Zapisuje dane do formatu pliku synchronizacji. `savedAt` jest tylko informacyjny. */
export function serializeSyncFile(data: SyncData, savedAt: number): string {
  const file = { format: SYNC_FILE_FORMAT, version: SYNC_FILE_VERSION, savedAt, records: data }
  return JSON.stringify(file)
}

export function countRecords(data: SyncData): number {
  return SYNC_TABLES.reduce((sum, table) => sum + (data[table]?.length ?? 0), 0)
}

export interface SyncEngineOptions {
  repository: Pick<BudgetRepository, 'exportSyncData' | 'importSyncData'>
  drive: DriveClient
  now?: () => number
  /** Ile razy próbować po konflikcie zapisu (ktoś zmienił plik w międzyczasie). */
  maxAttempts?: number
}

/**
 * Jedna synchronizacja: pobierz plik(i) z appDataFolder → scal per rekord → zapisz lokalnie → wyślij.
 *
 * Pierwsze logowanie na drugim urządzeniu: gdy lokalna baza nie ma danych użytkownika,
 * całość jest pobierana (lokalne tabele zastąpione). Gdy oba miejsca mają dane – scalanie,
 * a podsumowanie wraca do UI.
 *
 * Zapis warunkowy po ETag; przy 412 pobiera plik ponownie, scala i próbuje jeszcze raz.
 */
export class SyncEngine {
  private readonly repository: SyncEngineOptions['repository']
  private readonly drive: DriveClient
  private readonly now: () => number
  private readonly maxAttempts: number
  private running: Promise<SyncSummary> | null = null

  constructor(options: SyncEngineOptions) {
    this.repository = options.repository
    this.drive = options.drive
    this.now = options.now ?? Date.now
    this.maxAttempts = options.maxAttempts ?? 3
  }

  /** Ta sama obietnica dla równoległych wywołań – nigdy dwie synchronizacje naraz. */
  sync(): Promise<SyncSummary> {
    this.running ??= this.run().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async readRemote(): Promise<{ files: DriveFile[]; data: SyncData[] }> {
    const listed = await this.drive.list(SYNC_FILE_NAME)
    const files: DriveFile[] = []
    const data: SyncData[] = []
    for (const item of listed) {
      const meta = await this.drive.get(item.id)
      files.push({ ...item, ...meta })
      data.push(parseSyncFile(await this.drive.download(item.id)))
    }
    return { files, data }
  }

  private async run(): Promise<SyncSummary> {
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      const remote = await this.readRemote()
      const local = await this.repository.exportSyncData()
      const downloaded = remote.files.length > 0 && isSyncDataEmpty(local)
      const stats = zeroStats()

      let merged: SyncData
      if (downloaded) {
        merged = emptySyncData()
        for (const records of remote.data) {
          const result = mergeSyncData(merged, records, this.now())
          merged = result.data
          addStats(stats, result.stats)
        }
      } else {
        merged = local
        for (const records of remote.data) {
          const result = mergeSyncData(merged, records, this.now())
          merged = result.data
          addStats(stats, result.stats)
        }
      }

      await this.repository.importSyncData(merged, {
        replace: downloaded,
        purgeTombstonesBefore: this.now() - TOMBSTONE_TTL_DAYS * DAY_MS,
      })
      const content = serializeSyncFile(merged, this.now())
      const uploaded = countRecords(merged)
      const summary = { ...stats, downloaded, uploaded, at: this.now() }

      if (remote.files.length === 0) {
        await this.drive.create(SYNC_FILE_NAME, content)
        return summary
      }
      try {
        await this.drive.update(remote.files[0]!.id, content, remote.files[0]!.etag)
        return summary
      } catch (error) {
        if (error instanceof DriveConflictError && attempt < this.maxAttempts) continue
        throw error
      }
    }
    throw new SyncError('Plik synchronizacji zmienia się zbyt często – spróbuj ponownie.')
  }
}
