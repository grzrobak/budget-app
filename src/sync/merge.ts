import { SYNC_TABLES, type SyncData, type SyncRecord, type SyncTable } from '../data/repository'
import { TOMBSTONE_TTL_DAYS, type MergeResult, type MergeStats } from './types'

const DAY_MS = 24 * 60 * 60 * 1000

/** Tabele decydujące o tym, czy urządzenie ma dane użytkownika (grupy i ustawienia są domyślne). */
const USER_TABLES: readonly SyncTable[] = [
  'categories',
  'entries',
  'monthBudgets',
  'planRules',
  'accounts',
  'snapshots',
  'withdrawals',
  'goals',
]

/**
 * Czy to „pusta” baza: brak danych użytkownika. Domyślne grupy i ustawienia się nie liczą –
 * po pierwszym zalogowaniu na drugim urządzeniu pobieramy wtedy całość zamiast scalać.
 */
export function isSyncDataEmpty(data: SyncData): boolean {
  return USER_TABLES.every((table) => (data[table] ?? []).length === 0)
}

/** Stabilny JSON: klucze posortowane rekurencyjnie – do porównań i deterministycznych remisów. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/**
 * Który rekord wygrywa scalanie:
 * 1. nowszy `updatedAt` (porównanie per rekord – czas zapisu pliku nic nie zmienia),
 * 2. przy równym czasie usunięty wygrywa z aktywnym,
 * 3. dalej decyduje stabilna treść – ten sam wynik na każdym urządzeniu.
 */
export function pickNewer(local: SyncRecord, remote: SyncRecord): SyncRecord {
  if (local.updatedAt !== remote.updatedAt) return local.updatedAt > remote.updatedAt ? local : remote
  const localDeleted = Boolean(local.deletedAt)
  const remoteDeleted = Boolean(remote.deletedAt)
  if (localDeleted !== remoteDeleted) return localDeleted ? local : remote
  return canonicalJson(local) >= canonicalJson(remote) ? local : remote
}

const zeroStats = (): MergeStats => ({
  localOnly: 0,
  remoteOnly: 0,
  conflicts: 0,
  localWins: 0,
  remoteWins: 0,
  purged: 0,
})

function addStats(target: MergeStats, source: MergeStats): void {
  for (const key of Object.keys(target) as (keyof MergeStats)[]) target[key] += source[key]
}

export { zeroStats, addStats }

/**
 * Scala lokalne i zdalne dane per rekord po `updatedAt`, z nagrobkami (`deletedAt`).
 * Zegar urządzeń może się różnić – nie ufamy czasowi zapisu pliku, tylko polu każdego rekordu.
 * Nagrobki starsze niż 90 dni są usuwane z wyniku.
 */
export function mergeSyncData(local: SyncData, remote: SyncData, now: number): MergeResult {
  const stats = zeroStats()
  const data = {} as SyncData
  for (const table of SYNC_TABLES) {
    const localById = new Map((local[table] ?? []).map((record) => [record.id, record]))
    const remoteById = new Map((remote[table] ?? []).map((record) => [record.id, record]))
    const records: SyncRecord[] = []
    for (const id of new Set([...localById.keys(), ...remoteById.keys()])) {
      const mine = localById.get(id)
      const theirs = remoteById.get(id)
      let winner: SyncRecord
      if (mine && !theirs) {
        stats.localOnly++
        winner = mine
      } else if (!mine && theirs) {
        stats.remoteOnly++
        winner = theirs
      } else {
        winner = pickNewer(mine!, theirs!)
        if (canonicalJson(mine) !== canonicalJson(theirs)) {
          stats.conflicts++
          if (winner === mine) stats.localWins++
          else stats.remoteWins++
        }
      }
      if (winner.deletedAt && now - winner.deletedAt > TOMBSTONE_TTL_DAYS * DAY_MS) {
        stats.purged++
        continue
      }
      records.push(winner)
    }
    records.sort((a, b) => a.id.localeCompare(b.id))
    data[table] = records
  }
  return { data, stats }
}
