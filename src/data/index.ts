import { BudgetDatabase } from './dexie/db'
import { DexieBudgetRepository } from './dexie/DexieBudgetRepository'
import type { BudgetRepository } from './repository'

export type {
  AccountInput,
  BudgetRepository,
  CategoryInput,
  EntryInput,
  GoalInput,
  GroupInput,
  PlanRuleInput,
  SettingsInput,
  SnapshotInput,
  WithdrawalInput,
} from './repository'

/** Repozytorium używane przez aplikację. UI importuje je stąd, nigdy z `./dexie`. */
export const repository: BudgetRepository = new DexieBudgetRepository(new BudgetDatabase())
export { toCategoryInput } from './repository'
