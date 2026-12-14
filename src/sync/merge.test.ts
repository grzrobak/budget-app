import { describe, expect, it } from 'vitest'
import { emptySyncData, type SyncData, type SyncRecord } from '../data/repository'
import { canonicalJson, isSyncDataEmpty, mergeSyncData, pickNewer } from './merge'
import { TOMBSTONE_TTL_DAYS } from './types'

const DAY = 24 * 60 * 60 * 1000
const now = Date.UTC(2026, 11, 15)
const rec = (over: Partial<SyncRecord> & { id: string }): SyncRecord => ({ updatedAt: 1000, ...over })
const data = (patch: Partial<SyncData>): SyncData => ({ ...emptySyncData(), ...patch })

describe('isSyncDataEmpty – pusta baza do pierwszego pobrania', () => {
  it('domyślne grupy i ustawienia nie liczą się jako dane użytkownika', () => {
    expect(isSyncDataEmpty(emptySyncData())).toBe(true)
    expect(isSyncDataEmpty(data({ groups: [rec({ id: 'g' })], settings: [rec({ id: 's' })] }))).toBe(true)
    expect(isSyncDataEmpty(data({ categories: [rec({ id: 'c' })] }))).toBe(false)
    expect(isSyncDataEmpty(data({ entries: [rec({ id: 'e' })] }))).toBe(false)
  })
})

describe('mergeSyncData – scalanie per rekord', () => {
  it('zachowuje rekordy tylko z jednej strony', () => {
    const { data: merged, stats } = mergeSyncData(
      data({ categories: [rec({ id: 'lokalna' })] }),
      data({ categories: [rec({ id: 'zdalna' })] }),
      now,
    )
    expect(merged.categories.map((r) => r.id)).toEqual(['lokalna', 'zdalna'])
    expect(stats).toMatchObject({ localOnly: 1, remoteOnly: 1, conflicts: 0 })
  })

  it('w konflikcie wygrywa nowszy updatedAt – w obie strony', () => {
    const localNewer = mergeSyncData(
      data({ entries: [rec({ id: 'e', updatedAt: 20, amount: 2 })] }),
      data({ entries: [rec({ id: 'e', updatedAt: 10, amount: 1 })] }),
      now,
    )
    expect(localNewer.data.entries[0]).toMatchObject({ amount: 2 })
    expect(localNewer.stats).toMatchObject({ conflicts: 1, localWins: 1, remoteWins: 0 })

    const remoteNewer = mergeSyncData(
      data({ entries: [rec({ id: 'e', updatedAt: 10, amount: 1 })] }),
      data({ entries: [rec({ id: 'e', updatedAt: 20, amount: 2 })] }),
      now,
    )
    expect(remoteNewer.data.entries[0]).toMatchObject({ amount: 2 })
    expect(remoteNewer.stats).toMatchObject({ conflicts: 1, localWins: 0, remoteWins: 1 })
  })

  it('porównuje każdy rekord osobno, a nie całą stronę pliku (różne zegary urządzeń)', () => {
    // Zdalny plik jest „nowszy”, ale jeden z rekordów w nim jest starszy – przegrywa tylko on.
    const { data: merged } = mergeSyncData(
      data({ entries: [rec({ id: 'a', updatedAt: 100 }), rec({ id: 'b', updatedAt: 100 })] }),
      data({ entries: [rec({ id: 'a', updatedAt: 200 }), rec({ id: 'b', updatedAt: 50 })] }),
      now,
    )
    const byId = Object.fromEntries(merged.entries.map((r) => [r.id, r.updatedAt]))
    expect(byId).toEqual({ a: 200, b: 100 })
  })

  it('usunięcie (deletedAt) wygrywa, gdy jest nowsze; nowszy wpis przywraca rekord', () => {
    const deletedRemote = mergeSyncData(
      data({ entries: [rec({ id: 'e', updatedAt: now - 2 * DAY })] }),
      data({ entries: [rec({ id: 'e', updatedAt: now - DAY, deletedAt: now - DAY })] }),
      now,
    )
    expect(deletedRemote.data.entries[0]).toMatchObject({ id: 'e', deletedAt: now - DAY })

    const restoredLocal = mergeSyncData(
      data({ entries: [rec({ id: 'e', updatedAt: now })] }),
      data({ entries: [rec({ id: 'e', updatedAt: now - DAY, deletedAt: now - DAY })] }),
      now,
    )
    expect(restoredLocal.data.entries[0]).toMatchObject({ id: 'e', updatedAt: now })
    expect(restoredLocal.data.entries[0]!.deletedAt).toBeUndefined()
  })

  it('przy równym czasie usunięty wygrywa, a wynik nie zależy od kolejności stron', () => {
    const live = rec({ id: 'e', updatedAt: now - DAY })
    const tomb = rec({ id: 'e', updatedAt: now - DAY, deletedAt: now - DAY })
    expect(pickNewer(live, tomb)).toBe(tomb)
    expect(pickNewer(tomb, live)).toBe(tomb)
    const a = mergeSyncData(data({ entries: [live] }), data({ entries: [tomb] }), now).data
    const b = mergeSyncData(data({ entries: [tomb] }), data({ entries: [live] }), now).data
    expect(canonicalJson(a)).toBe(canonicalJson(b))
  })

  it('te same id w różnych tabelach to osobne rekordy', () => {
    const { data: merged } = mergeSyncData(
      data({ categories: [rec({ id: 'x', updatedAt: 10 })] }),
      data({ groups: [rec({ id: 'x', updatedAt: 20 })] }),
      now,
    )
    expect(merged.categories).toHaveLength(1)
    expect(merged.groups).toHaveLength(1)
  })

  it('usuwa nagrobki starsze niż 90 dni, młodsze zostawia', () => {
    const old = rec({ id: 'stary', updatedAt: 1, deletedAt: now - (TOMBSTONE_TTL_DAYS + 1) * DAY })
    const fresh = rec({ id: 'nowy', updatedAt: 1, deletedAt: now - (TOMBSTONE_TTL_DAYS - 1) * DAY })
    const { data: merged, stats } = mergeSyncData(data({ entries: [old, fresh] }), emptySyncData(), now)
    expect(merged.entries.map((r) => r.id)).toEqual(['nowy'])
    expect(stats.purged).toBe(1)
  })

  it('wynik nie zależy od kolejności rekordów w plikach', () => {
    const a = data({ entries: [rec({ id: '1', updatedAt: 5 }), rec({ id: '2', updatedAt: 5 })] })
    const b = data({ entries: [rec({ id: '2', updatedAt: 5, amount: 2 }), rec({ id: '1', updatedAt: 5 })] })
    expect(canonicalJson(mergeSyncData(a, b, now).data)).toBe(canonicalJson(mergeSyncData(b, a, now).data))
  })
})
