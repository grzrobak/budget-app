import { describe, expect, it } from 'vitest'
import { SyncQueue } from './queue'

function fakeStorage() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
  }
}

describe('SyncQueue – kolejka zmian offline', () => {
  it('znacznik czekających zmian przetrwa zamknięcie aplikacji', () => {
    const storage = fakeStorage()
    const queue = new SyncQueue(storage)
    expect(queue.pending).toBe(false)
    queue.markPending(1000)
    expect(new SyncQueue(storage).pending).toBe(true)
    expect(new SyncQueue(storage).pendingSince).toBe(1000)
  })

  it('pierwszy znacznik czasu zostaje przy kolejnych zmianach', () => {
    const queue = new SyncQueue(fakeStorage())
    queue.markPending(1000)
    queue.markPending(2000)
    expect(queue.pendingSince).toBe(1000)
  })

  it('udana synchronizacja czyści kolejkę i zapisuje czas', () => {
    const storage = fakeStorage()
    const queue = new SyncQueue(storage)
    queue.markPending(1000)
    queue.clear(5000)
    expect(queue.pending).toBe(false)
    expect(queue.lastSyncedAt).toBe(5000)
    expect(new SyncQueue(storage).lastSyncedAt).toBe(5000)
  })

  it('bez localStorage działa w pamięci i nie rzuca', () => {
    const queue = new SyncQueue(null)
    queue.markPending(1)
    expect(queue.pending).toBe(false) // brak trwałego magazynu
    expect(() => queue.clear()).not.toThrow()
  })
})
