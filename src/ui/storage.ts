/**
 * Prośba o trwały storage: przeglądarka nie usunie wtedy IndexedDB przy braku miejsca.
 * Brak API albo odmowa nie są błędem – dane i tak działają, tylko bez gwarancji trwałości.
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null
  try {
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return null
  }
}

export async function isStoragePersisted(): Promise<boolean | null> {
  if (!navigator.storage?.persisted) return null
  try {
    return await navigator.storage.persisted()
  } catch {
    return null
  }
}
