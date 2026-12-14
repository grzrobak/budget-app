import { BudgetDatabase } from './dexie/db'
import { DexieBudgetRepository } from './dexie/DexieBudgetRepository'
import type { BudgetRepository } from './repository'

export type { BudgetRepository, CategoryInput, EntryInput, GroupInput } from './repository'

/** Repozytorium używane przez aplikację. UI importuje je stąd, nigdy z `./dexie`. */
export const repository: BudgetRepository = new DexieBudgetRepository(new BudgetDatabase())
export { toCategoryInput } from './repository'
