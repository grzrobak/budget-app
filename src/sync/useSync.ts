import { useEffect, useSyncExternalStore } from 'react'
import { repository } from '../data'
import { GOOGLE_CLIENT_ID } from './config'
import { DriveError, GoogleDriveClient } from './drive'
import { SyncEngine } from './engine'
import { clearGoogleToken, DRIVE_APPDATA_SCOPE, loadGoogleToken, requestGoogleToken, storeGoogleToken } from './google'
import { SyncQueue } from './queue'
import type { SyncStatus, SyncSummary } from './types'

const ENABLED_KEY = 'budget-app:syncEnabled'
/** Po zmianie danych czekamy chwilę, żeby nie wysyłać każdego kliknięcia osobno. */
const DEBOUNCE_MS = 3000

const queue = new SyncQueue()

function readEnabled(): boolean {
  try {
    return globalThis.localStorage?.getItem(ENABLED_KEY) === '1'
  } catch {
    return false
  }
}

function writeEnabled(enabled: boolean): void {
  try {
    if (enabled) globalThis.localStorage?.setItem(ENABLED_KEY, '1')
    else globalThis.localStorage?.removeItem(ENABLED_KEY)
  } catch {
    // Prywatny tryb – ustawienie działa do końca sesji.
  }
}

const isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine)

/** Stan synchronizacji współdzielony przez nagłówek i Ustawienia (jeden na aplikację). */
class SyncStore {
  private statusValue: SyncStatus = {
    phase: 'idle',
    lastSyncedAt: queue.lastSyncedAt,
    pending: queue.pending,
    lastSummary: null,
    error: null,
  }
  private enabledValue = readEnabled()
  private readonly listeners = new Set<() => void>()

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getStatus = (): SyncStatus => this.statusValue
  getEnabled = (): boolean => this.enabledValue

  private emit(): void {
    for (const listener of this.listeners) listener()
  }

  setStatus(patch: Partial<SyncStatus>): void {
    this.statusValue = { ...this.statusValue, ...patch }
    this.emit()
  }

  setEnabled(enabled: boolean): void {
    this.enabledValue = enabled
    writeEnabled(enabled)
    this.emit()
  }
}

const store = new SyncStore()
let started = false
let syncing = false
let timer: ReturnType<typeof setTimeout> | undefined
let engine: SyncEngine | null = null

function getEngine(): SyncEngine {
  engine ??= new SyncEngine({
    repository,
    drive: new GoogleDriveClient({
      accessToken: async () => {
        const token = loadGoogleToken()
        if (!token || token.expiresAt <= Date.now()) throw new Error('Zaloguj się do Google.')
        return token.accessToken
      },
    }),
  })
  return engine
}

/** Token z sesji albo – z gestu użytkownika – nowe logowanie. */
async function ensureToken(interactive: boolean): Promise<boolean> {
  const stored = loadGoogleToken()
  if (stored && stored.expiresAt > Date.now()) return true
  if (!interactive) return false
  if (!GOOGLE_CLIENT_ID) {
    store.setStatus({ phase: 'error', error: 'Brak konfiguracji Google (VITE_GOOGLE_CLIENT_ID).' })
    return false
  }
  try {
    storeGoogleToken(await requestGoogleToken(GOOGLE_CLIENT_ID, DRIVE_APPDATA_SCOPE))
    return true
  } catch (error) {
    store.setStatus({ phase: 'needs-auth', error: String(error) })
    return false
  }
}

const isAuthError = (error: unknown): boolean =>
  (error instanceof DriveError && (error.status === 401 || error.status === 403)) ||
  (error instanceof Error && /zalog|token|google/i.test(error.message))

/** Jedno przebiegnięcie synchronizacji. `interactive` = może pokazać logowanie Google. */
async function runSync(interactive: boolean): Promise<SyncSummary | null> {
  if (syncing) return null
  if (!isOnline()) {
    store.setStatus({ phase: 'offline' })
    return null
  }
  if (!(await ensureToken(interactive))) {
    if (interactive) return null
    store.setStatus({ phase: 'needs-auth' })
    return null
  }
  syncing = true
  store.setStatus({ phase: 'syncing', error: null })
  try {
    const summary = await getEngine().sync()
    queue.clear(summary.at)
    store.setStatus({ phase: 'synced', lastSyncedAt: summary.at, pending: false, lastSummary: summary, error: null })
    if (summary.downloaded || summary.remoteOnly > 0 || summary.remoteWins > 0) {
      // Inne ekrany mają wczytać nowe dane.
      window.dispatchEvent(new Event('budget-app:synced'))
    }
    return summary
  } catch (error) {
    store.setStatus({ phase: isAuthError(error) ? 'needs-auth' : 'error', error: String(error) })
    return null
  } finally {
    syncing = false
  }
}

function schedule(): void {
  clearTimeout(timer)
  timer = setTimeout(() => {
    void runSync(false)
  }, DEBOUNCE_MS)
}

/** Połączenie z Google (gest użytkownika) – pierwsze logowanie i synchronizacja. */
export async function connect(): Promise<void> {
  if (!(await ensureToken(true))) return
  store.setEnabled(true)
  await runSync(false)
}

/** Przycisk „Synchronizuj” – może pokazać logowanie, gdy token wygasł. */
export async function syncNow(): Promise<void> {
  await runSync(true)
}

export function disconnect(): void {
  clearGoogleToken()
  store.setEnabled(false)
  store.setStatus({ phase: 'idle', pending: queue.pending, lastSummary: null, error: null })
}

function start(): void {
  if (started || typeof window === 'undefined') return
  started = true

  // Wyzwalacze: zmiana danych (debounce), powrót do karty, sieć, start.
  repository.subscribe(() => {
    if (syncing) return // zapis z samej synchronizacji nie kolejkuje kolejnej
    queue.markPending()
    store.setStatus({ pending: true, phase: isOnline() ? 'pending' : 'offline' })
    if (store.getEnabled()) schedule()
  })
  window.addEventListener('online', () => {
    store.setStatus({ phase: queue.pending ? 'pending' : 'synced' })
    if (queue.pending) schedule()
  })
  window.addEventListener('offline', () => store.setStatus({ phase: 'offline' }))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && store.getEnabled()) void runSync(false)
  })
  if (store.getEnabled()) void runSync(false)
}

export function useSync() {
  const status = useSyncExternalStore(store.subscribe, store.getStatus, store.getStatus)
  const enabled = useSyncExternalStore(store.subscribe, store.getEnabled, store.getEnabled)
  useEffect(() => {
    start()
  }, [])
  return {
    status,
    enabled,
    configured: Boolean(GOOGLE_CLIENT_ID),
    connect: () => void connect(),
    disconnect,
    syncNow: () => void syncNow(),
  }
}
