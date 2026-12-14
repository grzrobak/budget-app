const PENDING_KEY = 'budget-app:syncPending'
const LAST_SYNC_KEY = 'budget-app:lastSyncedAt'

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * Kolejka zmian offline. Same zmiany są trwale w IndexedDB (lokalna baza jest źródłem prawdy),
 * a tutaj trzymamy znacznik „czekają na wysłanie” i czas ostatniej udanej synchronizacji,
 * żeby po zamknięciu aplikacji wiedzieć, co jeszcze nie poszło na Dysk.
 */
export class SyncQueue {
  constructor(private readonly storage: StorageLike | null = globalThis.localStorage) {}

  private read(key: string): string | null {
    try {
      return this.storage?.getItem(key) ?? null
    } catch {
      return null
    }
  }

  private write(key: string, value: string | null): void {
    try {
      if (value === null) this.storage?.removeItem(key)
      else this.storage?.setItem(key, value)
    } catch {
      // Prywatny tryb przeglądarki – kolejka działa wtedy tylko w pamięci.
    }
  }

  get pending(): boolean {
    return this.read(PENDING_KEY) !== null
  }

  /** Od kiedy czekają zmiany. */
  get pendingSince(): number | null {
    const raw = this.read(PENDING_KEY)
    return raw ? Number(raw) : null
  }

  get lastSyncedAt(): number | null {
    const raw = this.read(LAST_SYNC_KEY)
    return raw ? Number(raw) : null
  }

  /** Zaznacza zmiany do wysłania (pierwszy znacznik czasu zostaje). */
  markPending(now = Date.now()): void {
    if (!this.pending) this.write(PENDING_KEY, String(now))
  }

  /** Po udanej synchronizacji: czyści kolejkę i zapamiętuje czas. */
  clear(now = Date.now()): void {
    this.write(PENDING_KEY, null)
    this.write(LAST_SYNC_KEY, String(now))
  }
}
