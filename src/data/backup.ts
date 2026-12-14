import { createDefaultGroups, migrateCategory, type LegacyCategory } from '../domain/groups'
import type { Category, Entry, Group, MonthBudget } from '../domain/types'
import type { BackupData } from './repository'

export class BackupError extends Error {}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const isInt = (x: unknown): x is number => Number.isSafeInteger(x)
const isMonth = (x: unknown) => isInt(x) && x >= 1 && x <= 12
const isBool = (x: unknown): x is boolean => typeof x === 'boolean'

function check(ok: boolean, what: string, i: number) {
  if (!ok) throw new BackupError(`Niepoprawny plik kopii: ${what} (rekord ${i + 1}).`)
}

const ACCOUNTING = ['regular', 'savings', 'business']

function checkGroup(g: unknown, i: number): Group {
  check(isObj(g), 'grupa nie jest obiektem', i)
  const x = g as Record<string, unknown>
  check(isStr(x.id) && isStr(x.name) && typeof x.order === 'number' && typeof x.updatedAt === 'number', 'pola grupy', i)
  check(isStr(x.color) && /^#[0-9a-fA-F]{6}$/.test(x.color), 'kolor grupy', i)
  return x as unknown as Group
}

/** Kategoria w formacie wersji kopii: v1 – wydatek z `group`, v2 – z `accounting` i `groupId`. */
function checkCategory(c: unknown, i: number, version: 1 | 2): LegacyCategory | Category {
  check(isObj(c), 'kategoria nie jest obiektem', i)
  const x = c as Record<string, unknown>
  check(isStr(x.id) && isStr(x.name) && isInt(x.defaultAmount) && typeof x.order === 'number', 'pola kategorii', i)
  check(isBool(x.archived) && typeof x.updatedAt === 'number', 'pola kategorii', i)
  if (x.kind === 'expense') {
    if (version === 1) check(ACCOUNTING.includes(x.group as string), 'grupa wydatku', i)
    else check(ACCOUNTING.includes(x.accounting as string) && isStr(x.groupId), 'rozliczenie i grupa wydatku', i)
  } else if (x.kind === 'income') check(isBool(x.includeInBalance), 'includeInBalance przychodu', i)
  else check(x.kind === 'tracker', 'rodzaj kategorii', i)
  return x as unknown as LegacyCategory | Category
}

function checkEntry(e: unknown, i: number): Entry {
  check(isObj(e), 'wpis nie jest obiektem', i)
  const x = e as Record<string, unknown>
  check(isStr(x.id) && isStr(x.categoryId) && isInt(x.year) && isMonth(x.month) && isInt(x.amount), 'pola wpisu', i)
  check(isBool(x.paid) && isStr(x.note) && typeof x.updatedAt === 'number', 'pola wpisu', i)
  check(x.method === null || x.method === 'standing_order' || x.method === 'manual', 'sposób płatności', i)
  check(x.includeInBalance === undefined || x.includeInBalance === null || isBool(x.includeInBalance), 'includeInBalance wpisu', i)
  return x as unknown as Entry
}

function checkBudget(b: unknown, i: number): MonthBudget {
  check(isObj(b), 'budżet nie jest obiektem', i)
  const x = b as Record<string, unknown>
  check(isStr(x.id) && isInt(x.year) && isMonth(x.month) && isInt(x.amount) && typeof x.updatedAt === 'number', 'pola budżetu', i)
  return x as unknown as MonthBudget
}

/**
 * Sprawdza plik kopii zapasowej (wynik `JSON.parse`) i zwraca dane w bieżącym formacie albo rzuca `BackupError`.
 * Kopia v1 (sprzed grup prezentacji) dostaje domyślne grupy i kategorie wg mapowania – jak migracja bazy.
 */
export function parseBackup(json: unknown, newId: () => string = () => crypto.randomUUID()): BackupData {
  if (!isObj(json) || json.format !== 'budget-app-backup') throw new BackupError('To nie jest plik kopii zapasowej tej aplikacji.')
  const version = json.version
  if (version !== 1 && version !== 2) throw new BackupError(`Nieobsługiwana wersja kopii: ${String(version)}.`)
  if (
    !Array.isArray(json.categories) ||
    !Array.isArray(json.entries) ||
    !Array.isArray(json.monthBudgets) ||
    (version === 2 && !Array.isArray(json.groups))
  ) {
    throw new BackupError('Niepoprawny plik kopii: brak list danych.')
  }
  const groups = version === 2 ? (json.groups as unknown[]).map(checkGroup) : createDefaultGroups(newId, Date.now())
  const groupIds = new Set(groups.map((g) => g.id))
  if (groupIds.size !== groups.length) throw new BackupError('Niepoprawny plik kopii: powtórzone id grupy.')
  const categories = json.categories.map((c, i) => migrateCategory(checkCategory(c, i, version), groups))
  const orphan = categories.find((c) => c.kind === 'expense' && !groupIds.has(c.groupId))
  if (orphan) throw new BackupError(`Niepoprawny plik kopii: kategoria „${orphan.name}” wskazuje nieistniejącą grupę.`)
  const entries = json.entries.map(checkEntry)
  const monthBudgets = json.monthBudgets.map(checkBudget)

  const ids = new Set(categories.map((c) => c.id))
  const missing = entries.find((e) => !ids.has(e.categoryId))
  if (missing) throw new BackupError(`Niepoprawny plik kopii: wpis ${missing.id} wskazuje nieistniejącą kategorię.`)
  const keys = new Set<string>()
  for (const e of entries) {
    const key = `${e.categoryId}|${e.year}|${e.month}`
    if (keys.has(key)) throw new BackupError(`Niepoprawny plik kopii: dwa wpisy dla tej samej komórki (${e.year}-${e.month}).`)
    keys.add(key)
  }
  const months = new Set<string>()
  for (const b of monthBudgets) {
    const key = `${b.year}|${b.month}`
    if (months.has(key)) throw new BackupError(`Niepoprawny plik kopii: dwa budżety dla ${b.year}-${b.month}.`)
    months.add(key)
  }

  return {
    format: 'budget-app-backup',
    version: 2,
    exportedAt: isStr(json.exportedAt) ? json.exportedAt : '',
    groups,
    categories,
    entries,
    monthBudgets,
  }
}

export const BACKUP_REMINDER_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

/** Czy przypomnieć o kopii: są dane, a kopii nie było albo minęło ponad 30 dni. */
export function backupReminderDue(lastBackupAt: number | null, now: number, hasData: boolean): boolean {
  if (!hasData) return false
  return lastBackupAt === null || now - lastBackupAt > BACKUP_REMINDER_DAYS * DAY_MS
}

// Data ostatniej kopii – w localStorage (to ustawienie urządzenia, nie dane budżetu; nie trafia do kopii).
const LAST_BACKUP_KEY = 'budget-app:lastBackupAt'

export function getLastBackupAt(): number | null {
  const raw = globalThis.localStorage?.getItem(LAST_BACKUP_KEY)
  const n = raw ? Number(raw) : NaN
  return Number.isFinite(n) ? n : null
}

export function setLastBackupAt(at: number): void {
  globalThis.localStorage?.setItem(LAST_BACKUP_KEY, String(at))
}
