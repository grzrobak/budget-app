import { describe, expect, it } from 'vitest'
import { emptySyncData, type SyncData, type SyncRecord } from '../data/repository'
import { DriveConflictError, type DriveClient, type DriveFile } from './drive'
import { SyncEngine, SyncError, parseSyncFile, serializeSyncFile } from './engine'
import { SYNC_FILE_NAME } from './types'

const rec = (over: Partial<SyncRecord> & { id: string }): SyncRecord => ({ updatedAt: 1000, ...over })
const data = (patch: Partial<SyncData>): SyncData => ({ ...emptySyncData(), ...patch })
const ids = (records: SyncRecord[]) => records.map((r) => r.id).sort()

class FakeDrive implements DriveClient {
  files = new Map<string, { name: string; content: string; version: number }>()
  seq = 0
  writes = 0
  /** Przy najbliższym zapisie „ktoś inny” zmienia plik i zapis dostaje konflikt. */
  conflictOnce: { extra: SyncData } | null = null

  async list(name: string): Promise<DriveFile[]> {
    return [...this.files].filter(([, f]) => f.name === name).map(([id, f]) => ({ id, name: f.name }))
  }
  async get(id: string): Promise<DriveFile> {
    const file = this.files.get(id)!
    return { id, name: file.name, etag: String(file.version) }
  }
  async download(id: string): Promise<string> {
    return this.files.get(id)!.content
  }
  async create(name: string, content: string): Promise<DriveFile> {
    const id = `file-${++this.seq}`
    this.writes++
    this.files.set(id, { name, content, version: 1 })
    return { id, name }
  }
  async update(id: string, content: string, etag?: string): Promise<DriveFile> {
    const file = this.files.get(id)!
    if (this.conflictOnce) {
      const { extra } = this.conflictOnce
      this.conflictOnce = null
      file.content = serializeSyncFile(extra, 0) // inny klient nadpisał plik
      file.version++
      throw new DriveConflictError()
    }
    if (etag !== undefined && etag !== String(file.version)) throw new DriveConflictError()
    this.writes++
    file.content = content
    file.version++
    return { id, name: file.name }
  }
}

class FakeRepository {
  data: SyncData
  replaces: boolean[] = []
  constructor(data: SyncData) {
    this.data = structuredClone(data)
  }
  async exportSyncData(): Promise<SyncData> {
    return structuredClone(this.data)
  }
  async importSyncData(data: SyncData, options?: { replace?: boolean }): Promise<void> {
    this.replaces.push(Boolean(options?.replace))
    this.data = structuredClone(data)
  }
}

function setup(local: SyncData, remote?: SyncData) {
  const drive = new FakeDrive()
  if (remote) drive.files.set('file-0', { name: SYNC_FILE_NAME, content: serializeSyncFile(remote, 1), version: 1 })
  const repository = new FakeRepository(local)
  const engine = new SyncEngine({ repository, drive, now: () => 10_000 })
  return { drive, repository, engine }
}

describe('SyncEngine – pobieranie, scalanie, wysyłanie', () => {
  it('puste urządzenie pobiera wszystko i zastępuje lokalne tabele', async () => {
    const remote = data({ categories: [rec({ id: 'zdalna', name: 'czynsz' })] })
    const { drive, repository, engine } = setup(data({ groups: [rec({ id: 'domyślna' })] }), remote)
    const summary = await engine.sync()
    expect(summary.downloaded).toBe(true)
    expect(repository.replaces).toEqual([true])
    expect(ids(repository.data.categories)).toEqual(['zdalna'])
    expect(repository.data.groups).toEqual([]) // zdalne grupy zamiast domyślnych
    const file = parseSyncFile(drive.files.get('file-0')!.content)
    expect(ids(file.categories)).toEqual(['zdalna'])
  })

  it('oba miejsca mają dane – scala per rekord i wysyła wynik', async () => {
    const local = data({ entries: [rec({ id: 'a', updatedAt: 10, amount: 2 })] })
    const remote = data({ entries: [rec({ id: 'a', updatedAt: 5, amount: 1 }), rec({ id: 'b', updatedAt: 7 })] })
    const { drive, repository, engine } = setup(local, remote)
    const summary = await engine.sync()
    expect(summary).toMatchObject({ downloaded: false, remoteOnly: 1, conflicts: 1, localWins: 1, remoteWins: 0 })
    expect(repository.replaces).toEqual([false])
    expect(repository.data.entries.find((r) => r.id === 'a')).toMatchObject({ amount: 2 })
    expect(ids(repository.data.entries)).toEqual(['a', 'b'])
    const file = parseSyncFile(drive.files.get('file-0')!.content)
    expect(ids(file.entries)).toEqual(['a', 'b'])
    expect(file.entries.find((r) => r.id === 'a')).toMatchObject({ amount: 2 })
  })

  it('bez pliku na Dysku tworzy go z lokalnymi danymi', async () => {
    const { drive, engine } = setup(data({ entries: [rec({ id: 'a' })] }))
    const summary = await engine.sync()
    expect(summary.downloaded).toBe(false)
    expect(drive.files.size).toBe(1)
    expect(ids(parseSyncFile([...drive.files.values()][0]!.content).entries)).toEqual(['a'])
  })

  it('konflikt zapisu: pobiera ponownie, scala i próbuje jeszcze raz', async () => {
    const local = data({ entries: [rec({ id: 'a', updatedAt: 10 })] })
    const remote = data({ entries: [rec({ id: 'a', updatedAt: 5 })] })
    const { drive, repository, engine } = setup(local, remote)
    drive.conflictOnce = { extra: data({ entries: [rec({ id: 'b', updatedAt: 7 })] }) }
    const summary = await engine.sync()
    expect(summary.downloaded).toBe(false)
    expect(ids(repository.data.entries)).toEqual(['a', 'b'])
    expect(ids(parseSyncFile(drive.files.get('file-0')!.content).entries)).toEqual(['a', 'b'])
  })

  it('po wyczerpaniu prób konflikt jest błędem', async () => {
    const { drive } = setup(data({ entries: [rec({ id: 'a' })] }), data({ entries: [rec({ id: 'a' })] }))
    drive.conflictOnce = { extra: data({ entries: [rec({ id: 'b' })] }) }
    const oneAttempt = new SyncEngine({
      repository: new FakeRepository(emptySyncData()),
      drive,
      now: () => 10_000,
      maxAttempts: 1,
    })
    await expect(oneAttempt.sync()).rejects.toThrow(DriveConflictError)
  })

  it('uszkodzony plik przerywa synchronizację bez zmian lokalnych', async () => {
    const drive = new FakeDrive()
    drive.files.set('file-0', { name: SYNC_FILE_NAME, content: '{nie json', version: 1 })
    const repository = new FakeRepository(data({ entries: [rec({ id: 'a' })] }))
    const engine = new SyncEngine({ repository, drive, now: () => 1 })
    await expect(engine.sync()).rejects.toThrow(SyncError)
    expect(repository.replaces).toEqual([])
    expect(repository.data.entries).toHaveLength(1)
  })

  it('równoległe wywołania to jedna synchronizacja', async () => {
    const { drive, engine } = setup(data({ entries: [rec({ id: 'a' })] }))
    await Promise.all([engine.sync(), engine.sync(), engine.sync()])
    expect(drive.writes).toBe(1)
  })
})
