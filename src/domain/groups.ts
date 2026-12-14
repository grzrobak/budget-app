import type { Grosze } from './money'
import { nameKey } from './names'
import type { Accounting, Category, ExpenseCategory, Group, Id, IncomeCategory, Timestamp, TrackerCategory } from './types'

/** Etykiety rozliczenia (obliczenia) – osobne od grup prezentacji. */
export const ACCOUNTING_LABELS: Record<Accounting, string> = {
  regular: 'Zwykłe',
  savings: 'Oszczędności',
  business: 'Działalność',
}

export const ACCOUNTING_ORDER: Accounting[] = ['regular', 'savings', 'business']

/** Grupa dla wydatków, których nazwa nie pasuje do mapowania. */
export const OTHER_GROUP_NAME = 'Inne'

/**
 * Reguła dopasowania nazwy kategorii (po `nameKey`: bez wielkości liter i nadmiarowych spacji):
 * - `exact` – cała nazwa,
 * - `prefix` – początek nazwy (całe słowa: „plus” pasuje do „plus abonament”, nie do „plusk”),
 * - `word` – nazwa zawiera takie słowo lub frazę (całe słowa).
 */
export interface MatchRule {
  exact?: readonly string[]
  prefix?: readonly string[]
  word?: readonly string[]
}

/**
 * Domyślne grupy prezentacji i ogólne reguły dopasowania nazw kategorii. Używane przy migracji bazy,
 * przy przywracaniu starej kopii i przy imporcie z arkusza. Reguły sprawdzane są w kolejności grup;
 * wygrywa pierwsza pasująca. Nic nie pasuje → „Inne” (do ręcznego przypisania).
 * Repozytorium jest publiczne: tylko ogólne słowa, bez imion i nazw pozycji z prawdziwych danych.
 */
export const DEFAULT_GROUPS: readonly { name: string; color: string; rules: MatchRule }[] = [
  {
    name: 'Kredyt',
    color: '#8e5b3e',
    rules: { exact: ['kredyt hipoteczny', 'wkład własny'], prefix: ['nadpłata dom'] },
  },
  {
    name: 'Raty',
    color: '#b5651d',
    rules: { word: ['raty', 'rata'], prefix: ['konsolidacja', 'nadpłata konsolidacji', 'ikea'] },
  },
  {
    name: 'Dom i media',
    color: '#2f6fb0',
    rules: {
      exact: ['gaz', 'prąd', 'fotowoltaika', 'śmieci', 'woda', 'internet', 'multimedia', 'kablówka', 'opłaty mieszkaniowe'],
    },
  },
  { name: 'Telefony', color: '#5a5fc8', rules: { prefix: ['nju', 'plus', 'orange', 'play', 't-mobile'] } },
  {
    name: 'Ubezpieczenia i zdrowie',
    color: '#c0392b',
    rules: { prefix: ['ubezpieczenie'], exact: ['luxmed', 'medicover', 'leki'] },
  },
  {
    name: 'Dzieci',
    color: '#d4a017',
    // „zaj. dodatkowe” jako fraza w dowolnym miejscu – zwykle stoi po czyjejś nazwie.
    rules: { prefix: ['przedszkole', 'obiady'], word: ['zaj. dodatkowe'], exact: ['judo', 'angielski', 'szachy'] },
  },
  { name: 'Samochód', color: '#607d8b', rules: { exact: ['samochód'] } },
  { name: 'Oszczędności', color: '#1f6f50', rules: { prefix: ['oszczędności', 'na pekao'] } },
  { name: 'Wydatki bieżące', color: '#e67e22', rules: { exact: ['karta', 'catering', 'inne', 'wyjazdy'] } },
  { name: 'Rodzina', color: '#9c4f96', rules: {} },
  { name: 'Działalność', color: '#455a64', rules: { exact: ['księgowa'], prefix: ['działalność'] } },
  { name: OTHER_GROUP_NAME, color: '#8a8a8a', rules: {} },
]

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Granica słowa dla polskich liter (\b w JS nie zna „ą”, „ż”…). */
const wordRe = (phrase: string, anchored: boolean) =>
  new RegExp(`${anchored ? '^' : '(?:^|[^\\p{L}\\p{N}])'}${escape(nameKey(phrase))}(?=$|[^\\p{L}\\p{N}])`, 'u')

export function matchesRule(categoryName: string, rule: MatchRule): boolean {
  const key = nameKey(categoryName)
  return (
    (rule.exact ?? []).some((e) => nameKey(e) === key) ||
    (rule.prefix ?? []).some((p) => wordRe(p, true).test(key)) ||
    (rule.word ?? []).some((w) => wordRe(w, false).test(key))
  )
}

/** Nazwa domyślnej grupy dla nazwy kategorii (nic nie pasuje → „Inne”). */
export function defaultGroupName(categoryName: string): string {
  return DEFAULT_GROUPS.find((g) => matchesRule(categoryName, g.rules))?.name ?? OTHER_GROUP_NAME
}

/** Domyślne grupy jako rekordy. */
export function createDefaultGroups(newId: () => Id, now: Timestamp): Group[] {
  return DEFAULT_GROUPS.map((g, i) => ({ id: newId(), name: g.name, order: i + 1, color: g.color, updatedAt: now }))
}

/**
 * Grupa dla kategorii wg mapowania: grupa o nazwie z mapowania, a gdy jej nie ma (np. usunięta) – „Inne”,
 * a gdy i tej nie ma – ostatnia grupa. `undefined` tylko przy pustej liście grup.
 */
export function groupIdForCategory(categoryName: string, groups: readonly Group[]): Id | undefined {
  return resolveGroupId(defaultGroupName(categoryName), groups)
}

/** Id grupy o danej nazwie (bez wielkości liter); gdy jej nie ma – „Inne”, a gdy i tej – ostatnia grupa. */
export function resolveGroupId(groupName: string, groups: readonly Group[]): Id | undefined {
  const byName = (n: string) => groups.find((g) => nameKey(g.name) === nameKey(n))
  const sorted = [...groups].sort((a, b) => a.order - b.order)
  return (byName(groupName) ?? byName(OTHER_GROUP_NAME) ?? sorted.at(-1))?.id
}

/** Kategoria sprzed pól dodanych w v2/v3 – tylko do migracji starych danych i kopii. */
export type LegacyExpenseCategory = Omit<
  ExpenseCategory,
  'accounting' | 'groupId' | 'method' | 'variable' | 'deletedAt'
> & { group: Accounting }
export type LegacyCategory =
  | Omit<IncomeCategory, 'method' | 'variable' | 'deletedAt'>
  | Omit<TrackerCategory, 'method' | 'variable' | 'deletedAt'>
  | LegacyExpenseCategory

/**
 * Migracja kategorii ze starego formatu (baza v1/v2, kopia v1/v2) do bieżącego:
 * `group` → `accounting` (bez zmian), grupa prezentacji wg mapowania, domyślne `method`/`variable`.
 */
export function migrateCategory(category: LegacyCategory | Category, groups: readonly Group[]): Category {
  if (category.kind === 'expense' && 'group' in category) {
    const { group, ...rest } = category
    const groupId = groupIdForCategory(category.name, groups)
    if (!groupId) throw new Error('Brak grup do przypisania kategorii.')
    return { method: 'manual', variable: false, deletedAt: null, ...rest, accounting: group, groupId }
  }
  if ('method' in category && 'variable' in category) return category as Category
  return { method: 'manual', variable: false, deletedAt: null, ...category }
}

// ---------- Sekcje list (Miesiąc, Rok, Kategorie) ----------

export const INCOME_SECTION = 'income'
export const TRACKER_SECTION = 'tracker'
const UNGROUPED_SECTION = 'ungrouped'

/** Klucz sekcji kategorii: przychody i salda mają stałe sekcje, wydatki – swoją grupę. */
export function sectionKeyOf(category: Category): string {
  return category.kind === 'income' ? INCOME_SECTION : category.kind === 'tracker' ? TRACKER_SECTION : category.groupId
}

export interface SectionInfo {
  /** `income`, `tracker` albo id grupy. */
  id: string
  label: string
  /** Kolor grupy; `null` dla przychodów i sald. */
  color: string | null
  kind: 'income' | 'expense' | 'tracker'
}

/** Kolejność sekcji: Przychody, grupy wydatków wg `order`, (Bez grupy), Salda. */
export function sectionInfos(groups: readonly Group[]): SectionInfo[] {
  return [
    { id: INCOME_SECTION, label: 'Przychody', color: null, kind: 'income' },
    ...[...groups]
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'pl'))
      .map((g): SectionInfo => ({ id: g.id, label: g.name, color: g.color, kind: 'expense' })),
    { id: UNGROUPED_SECTION, label: 'Bez grupy', color: null, kind: 'expense' },
    { id: TRACKER_SECTION, label: 'Salda', color: null, kind: 'tracker' },
  ]
}

/**
 * Dzieli elementy na sekcje w stałej kolejności; puste sekcje są pomijane.
 * Wydatki z nieistniejącą grupą trafiają do „Bez grupy” (nie powinno się zdarzać, ale nic nie ginie).
 */
export function groupIntoSections<T>(
  items: readonly T[],
  categoryOf: (item: T) => Category,
  groups: readonly Group[],
): (SectionInfo & { items: T[] })[] {
  const known = new Set(groups.map((g) => g.id))
  const buckets = new Map<string, T[]>()
  for (const item of items) {
    const key = sectionKeyOf(categoryOf(item))
    const id = key === INCOME_SECTION || key === TRACKER_SECTION || known.has(key) ? key : UNGROUPED_SECTION
    const list = buckets.get(id) ?? []
    list.push(item)
    buckets.set(id, list)
  }
  return sectionInfos(groups)
    .filter((s) => buckets.has(s.id))
    .map((s) => ({ ...s, items: buckets.get(s.id)! }))
}

/** Suma kwot (np. sekcji); salda nie mają sumy. */
export const sumAmounts = (amounts: readonly (Grosze | undefined)[]): Grosze =>
  amounts.reduce<number>((sum, a) => sum + (a ?? 0), 0)

/**
 * Przesuwa grupę o jedno miejsce (-1 w górę, +1 w dół). Zwraca tylko grupy ze zmienioną kolejnością
 * (przy powtarzających się `order` najpierw numeruje wszystkie od nowa).
 */
export function moveGroup(groups: readonly Group[], id: Id, direction: -1 | 1): Group[] {
  const all = [...groups].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'pl'))
  const orders = new Map(all.map((g, i) => [g.id, new Set(all.map((x) => x.order)).size === all.length ? g.order : i + 1]))
  const index = all.findIndex((g) => g.id === id)
  const other = all[index + direction]
  if (index < 0 || !other) return []
  const a = orders.get(id)!
  orders.set(id, orders.get(other.id)!)
  orders.set(other.id, a)
  return all.filter((g) => orders.get(g.id) !== g.order).map((g) => ({ ...g, order: orders.get(g.id)! }))
}

/** Błąd nazwy grupy albo null (niepusta, unikalna bez względu na wielkość liter). */
export function groupNameError(groups: readonly Group[], name: string, selfId?: Id): string | null {
  const key = nameKey(name)
  if (key === '') return 'Podaj nazwę.'
  const clash = groups.find((g) => g.id !== selfId && nameKey(g.name) === key)
  return clash ? `Grupa „${clash.name}” już istnieje.` : null
}
