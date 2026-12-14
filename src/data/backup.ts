import { createDefaultGroups, migrateCategory, type LegacyCategory } from '../domain/groups'
import {
  DEFAULT_SAFETY_BUFFER,
  SETTINGS_ID,
  type Account,
  type Category,
  type Entry,
  type Goal,
  type Group,
  type MonthBudget,
  type PlanRule,
  type Settings,
  type Snapshot,
  type Withdrawal,
} from '../domain/types'
import type { BackupData } from './repository'

export class BackupError extends Error {}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const isInt = (x: unknown): x is number => Number.isSafeInteger(x)
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isMonth = (x: unknown) => isInt(x) && x >= 1 && x <= 12
const isBool = (x: unknown): x is boolean => typeof x === 'boolean'

function check(ok: boolean, what: string, i: number) {
  if (!ok) throw new BackupError(`Niepoprawny plik kopii: ${what} (rekord ${i + 1}).`)
}

const ACCOUNTING = ['regular', 'savings', 'business']
const METHODS = ['standing_order', 'manual']
const FREQUENCIES = ['monthly', 'months', 'once']
const ACCOUNT_TYPES = ['loan', 'savings', 'other']
const GOAL_TYPES = ['contributions', 'balance']

/** Wspólne pola metadanych rekordu: id, updatedAt, opcjonalny deletedAt. */
function checkMeta(x: Record<string, unknown>, i: number): void {
  check(isStr(x.id) && typeof x.updatedAt === 'number', 'id i updatedAt', i)
  check(
    x.deletedAt === undefined || x.deletedAt === null || typeof x.deletedAt === 'number',
    'deletedAt',
    i,
  )
}

function checkYearMonth(x: unknown): boolean {
  if (!isObj(x)) return false
  return isInt(x.year) && isMonth(x.month)
}

function checkGroup(g: unknown, i: number): Group {
  check(isObj(g), 'grupa nie jest obiektem', i)
  const x = g as Record<string, unknown>
  checkMeta(x, i)
  check(isStr(x.name) && typeof x.order === 'number', 'pola grupy', i)
  check(isStr(x.color) && /^#[0-9a-fA-F]{6}$/.test(x.color), 'kolor grupy', i)
  return x as unknown as Group
}

/** Kategoria w formacie wersji kopii: v1 – wydatek z `group`, v2/v3 – z `accounting` i `groupId`. */
function checkCategory(c: unknown, i: number, version: 1 | 2 | 3): LegacyCategory | Category {
  check(isObj(c), 'kategoria nie jest obiektem', i)
  const x = c as Record<string, unknown>
  checkMeta(x, i)
  check(isStr(x.name) && isInt(x.defaultAmount) && typeof x.order === 'number', 'pola kategorii', i)
  check(isBool(x.archived), 'archived kategorii', i)
  if (x.kind === 'expense') {
    if (version === 1) check(ACCOUNTING.includes(x.group as string), 'grupa wydatku', i)
    else check(ACCOUNTING.includes(x.accounting as string) && isStr(x.groupId), 'rozliczenie i grupa wydatku', i)
  } else if (x.kind === 'income') check(isBool(x.includeInBalance), 'includeInBalance przychodu', i)
  else check(x.kind === 'tracker', 'rodzaj kategorii', i)
  check(x.method === undefined || METHODS.includes(x.method as string), 'sposób płatności kategorii', i)
  check(x.variable === undefined || isBool(x.variable), 'variable kategorii', i)
  return x as unknown as LegacyCategory | Category
}

function checkEntry(e: unknown, i: number, version: 1 | 2 | 3): Entry {
  check(isObj(e), 'wpis nie jest obiektem', i)
  const x = e as Record<string, unknown>
  checkMeta(x, i)
  check(isStr(x.categoryId) && isInt(x.year) && isMonth(x.month) && isInt(x.amount), 'pola wpisu', i)
  check(isBool(x.paid) && isStr(x.note), 'pola wpisu', i)
  check(x.method === null || METHODS.includes(x.method as string), 'sposób płatności', i)
  check(x.includeInBalance === undefined || x.includeInBalance === null || isBool(x.includeInBalance), 'includeInBalance wpisu', i)
  if (version === 3) check(isInt(x.planned), 'plan wpisu', i)
  return {
    ...x,
    planned: version === 3 ? x.planned : x.amount,
    deletedAt: (x.deletedAt as number | null | undefined) ?? null,
  } as unknown as Entry
}

function checkBudget(b: unknown, i: number): MonthBudget {
  check(isObj(b), 'budżet nie jest obiektem', i)
  const x = b as Record<string, unknown>
  checkMeta(x, i)
  check(isInt(x.year) && isMonth(x.month) && isInt(x.amount), 'pola budżetu', i)
  return { ...x, deletedAt: (x.deletedAt as number | null | undefined) ?? null } as unknown as MonthBudget
}

function checkPlanRule(r: unknown, i: number): PlanRule {
  check(isObj(r), 'reguła planu nie jest obiektem', i)
  const x = r as Record<string, unknown>
  checkMeta(x, i)
  check(isStr(x.categoryId) && isInt(x.amount), 'pola reguły planu', i)
  check(FREQUENCIES.includes(x.frequency as string), 'częstotliwość reguły', i)
  check(Array.isArray(x.months) && x.months.every(isMonth), 'miesiące reguły', i)
  check(checkYearMonth(x.from), 'początek reguły', i)
  check(x.to === null || checkYearMonth(x.to), 'koniec reguły', i)
  return x as unknown as PlanRule
}

function checkAccount(a: unknown, i: number): Account {
  check(isObj(a), 'konto nie jest obiektem', i)
  const x = a as Record<string, unknown>
  checkMeta(x, i)
  check(isStr(x.name) && ACCOUNT_TYPES.includes(x.type as string), 'pola konta', i)
  check(isInt(x.monthlyDelta), 'monthlyDelta konta', i)
  check(
    Array.isArray(x.flows) &&
      x.flows.every((f) => isObj(f) && isStr(f.categoryId) && isNum(f.factor)),
    'przepływy konta',
    i,
  )
  return x as unknown as Account
}

function checkSnapshot(s: unknown, i: number): Snapshot {
  check(isObj(s), 'stan konta nie jest obiektem', i)
  const x = s as Record<string, unknown>
  checkMeta(x, i)
  check(isStr(x.accountId) && isInt(x.year) && isMonth(x.month) && isInt(x.value), 'pola stanu konta', i)
  return x as unknown as Snapshot
}

function checkWithdrawal(w: unknown, i: number): Withdrawal {
  check(isObj(w), 'wypłata nie jest obiektem', i)
  const x = w as Record<string, unknown>
  checkMeta(x, i)
  check(isStr(x.accountId) && isInt(x.year) && isMonth(x.month) && isInt(x.amount) && isStr(x.note), 'pola wypłaty', i)
  return x as unknown as Withdrawal
}

function checkGoal(g: unknown, i: number): Goal {
  check(isObj(g), 'cel nie jest obiektem', i)
  const x = g as Record<string, unknown>
  checkMeta(x, i)
  check(isInt(x.year) && GOAL_TYPES.includes(x.type as string) && isInt(x.target), 'pola celu', i)
  check(x.categoryId === null || isStr(x.categoryId), 'kategoria celu', i)
  check(x.accountId === null || isStr(x.accountId), 'konto celu', i)
  return x as unknown as Goal
}

function checkSettings(s: unknown, i: number): Settings {
  check(isObj(s), 'ustawienia nie są obiektem', i)
  const x = s as Record<string, unknown>
  checkMeta(x, i)
  check(isInt(x.safetyBuffer), 'bezpieczny zapas', i)
  return x as unknown as Settings
}

const defaultBackupSettings = (): Settings => ({
  id: SETTINGS_ID,
  safetyBuffer: DEFAULT_SAFETY_BUFFER,
  updatedAt: 0,
  deletedAt: null,
})

/**
 * Sprawdza plik kopii zapasowej (wynik `JSON.parse`) i zwraca dane w bieżącym formacie (v3)
 * albo rzuca `BackupError`. Starsze kopie są migrowane jak baza: v1 dostaje domyślne grupy,
 * v1/v2 – `planned = amount`, domyślne `method`/`variable` i puste nowe tabele.
 */
export function parseBackup(json: unknown, newId: () => string = () => crypto.randomUUID()): BackupData {
  if (!isObj(json) || json.format !== 'budget-app-backup') throw new BackupError('To nie jest plik kopii zapasowej tej aplikacji.')
  const version = json.version
  if (version !== 1 && version !== 2 && version !== 3) {
    throw new BackupError(`Nieobsługiwana wersja kopii: ${String(version)}.`)
  }
  const v = version as 1 | 2 | 3
  const isV3 = v === 3
  if (
    !Array.isArray(json.categories) ||
    !Array.isArray(json.entries) ||
    !Array.isArray(json.monthBudgets) ||
    (v >= 2 && !Array.isArray(json.groups)) ||
    (isV3 &&
      (!Array.isArray(json.planRules) ||
        !Array.isArray(json.accounts) ||
        !Array.isArray(json.snapshots) ||
        !Array.isArray(json.withdrawals) ||
        !Array.isArray(json.goals) ||
        !isObj(json.settings)))
  ) {
    throw new BackupError('Niepoprawny plik kopii: brak list danych.')
  }

  const groups = v >= 2 ? (json.groups as unknown[]).map(checkGroup) : createDefaultGroups(newId, Date.now())
  const groupIds = new Set(groups.map((g) => g.id))
  if (groupIds.size !== groups.length) throw new BackupError('Niepoprawny plik kopii: powtórzone id grupy.')
  const categories = (json.categories as unknown[]).map((c, i) => migrateCategory(checkCategory(c, i, v), groups))
  const orphan = categories.find((c) => c.kind === 'expense' && !groupIds.has(c.groupId))
  if (orphan) throw new BackupError(`Niepoprawny plik kopii: kategoria „${orphan.name}” wskazuje nieistniejącą grupę.`)
  const entries = (json.entries as unknown[]).map((e, i) => checkEntry(e, i, v))
  const monthBudgets = (json.monthBudgets as unknown[]).map(checkBudget)

  const planRules = v === 3 ? (json.planRules as unknown[]).map(checkPlanRule) : []
  const accounts = v === 3 ? (json.accounts as unknown[]).map(checkAccount) : []
  const snapshots = v === 3 ? (json.snapshots as unknown[]).map(checkSnapshot) : []
  const withdrawals = v === 3 ? (json.withdrawals as unknown[]).map(checkWithdrawal) : []
  const goals = v === 3 ? (json.goals as unknown[]).map(checkGoal) : []
  const settings = v === 3 ? checkSettings(json.settings, 0) : defaultBackupSettings()

  const categoryIds = new Set(categories.map((c) => c.id))
  const missingCategory = entries.find((e) => !categoryIds.has(e.categoryId))
  if (missingCategory) {
    throw new BackupError(`Niepoprawny plik kopii: wpis ${missingCategory.id} wskazuje nieistniejącą kategorię.`)
  }
  const missingRuleCategory = planRules.find((r) => !categoryIds.has(r.categoryId))
  if (missingRuleCategory) {
    throw new BackupError(`Niepoprawny plik kopii: reguła planu ${missingRuleCategory.id} wskazuje nieistniejącą kategorię.`)
  }

  const accountIds = new Set(accounts.map((a) => a.id))
  for (const [what, record] of [
    ['stan konta', snapshots.find((s) => !accountIds.has(s.accountId))],
    ['wypłata', withdrawals.find((w) => !accountIds.has(w.accountId))],
    ['cel', goals.find((g) => g.accountId !== null && !accountIds.has(g.accountId))],
  ] as const) {
    if (record) throw new BackupError(`Niepoprawny plik kopii: ${what} ${record.id} wskazuje nieistniejące konto.`)
  }
  const missingGoalCategory = goals.find((g) => g.categoryId !== null && !categoryIds.has(g.categoryId))
  if (missingGoalCategory) {
    throw new BackupError(`Niepoprawny plik kopii: cel ${missingGoalCategory.id} wskazuje nieistniejącą kategorię.`)
  }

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
  const snapshotKeys = new Set<string>()
  for (const s of snapshots) {
    const key = `${s.accountId}|${s.year}|${s.month}`
    if (snapshotKeys.has(key)) throw new BackupError(`Niepoprawny plik kopii: dwa stany tego samego konta (${s.year}-${s.month}).`)
    snapshotKeys.add(key)
  }

  return {
    format: 'budget-app-backup',
    version: 3,
    exportedAt: isStr(json.exportedAt) ? json.exportedAt : '',
    groups,
    categories,
    entries,
    monthBudgets,
    planRules,
    accounts,
    snapshots,
    withdrawals,
    goals,
    settings,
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
