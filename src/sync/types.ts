import type { SyncData } from '../data/repository'

export const SYNC_FILE_NAME = 'budget-app-sync.json'
export const SYNC_FILE_FORMAT = 'budget-app-sync'
export const SYNC_FILE_VERSION = 1
/** Nagrobki starsze niż tyle dni są usuwane ze scalonych danych (SPEC: czyszczone po 90 dniach). */
export const TOMBSTONE_TTL_DAYS = 90

/** Jeden plik JSON w appDataFolder na Dysku użytkownika. */
export interface SyncFile {
  format: typeof SYNC_FILE_FORMAT
  version: typeof SYNC_FILE_VERSION
  /** Czas zapisu pliku – tylko informacyjnie; scalanie porównuje rekordy po `updatedAt`. */
  savedAt: number
  records: SyncData
}

export interface MergeStats {
  /** Rekordy tylko po jednej stronie. */
  localOnly: number
  remoteOnly: number
  /** Rekordy istniejące po obu stronach, ale różne. */
  conflicts: number
  localWins: number
  remoteWins: number
  /** Nagrobki starsze niż 90 dni usunięte przy scalaniu. */
  purged: number
}

export interface MergeResult {
  data: SyncData
  stats: MergeStats
}

export type SyncPhase = 'idle' | 'syncing' | 'synced' | 'pending' | 'offline' | 'needs-auth' | 'error'

export interface SyncSummary extends MergeStats {
  /** Pierwsza synchronizacja na urządzeniu bez danych użytkownika – pobrano całość. */
  downloaded: boolean
  /** Ile rekordów ma zapisany plik na Dysku. */
  uploaded: number
  at: number
}

export interface SyncStatus {
  phase: SyncPhase
  lastSyncedAt: number | null
  pending: boolean
  /** Podsumowanie ostatniego scalenia (do pokazania w Ustawieniach). */
  lastSummary: SyncSummary | null
  error: string | null
}
