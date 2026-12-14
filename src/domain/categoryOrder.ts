import { sectionKeyOf } from './groups'
import type { Category } from './types'

const byOrder = (a: Category, b: Category) => a.order - b.order || a.name.localeCompare(b.name, 'pl')

/**
 * Przesuwa kategorię o jedno miejsce w górę (-1) lub w dół (+1) w obrębie jej sekcji (przychody, grupa wydatków, salda)
 * (i tej samej listy: aktywne / zarchiwizowane). Zwraca tylko kategorie ze zmienioną kolejnością.
 * Gdy wartości `order` się powtarzają (np. po imporcie), najpierw numeruje wszystkie od nowa.
 */
export function moveCategory(categories: readonly Category[], id: string, direction: -1 | 1): Category[] {
  const all = [...categories].sort(byOrder)
  const orders = new Map(all.map((c) => [c.id, c.order]))
  if (new Set(all.map((c) => c.order)).size !== all.length) all.forEach((c, i) => orders.set(c.id, i + 1))

  const target = all.find((c) => c.id === id)
  if (!target) return []
  const peers = all.filter((c) => sectionKeyOf(c) === sectionKeyOf(target) && c.archived === target.archived)
  const other = peers[peers.indexOf(target) + direction]
  if (!other) return []

  const a = orders.get(target.id)!
  orders.set(target.id, orders.get(other.id)!)
  orders.set(other.id, a)
  return all.filter((c) => orders.get(c.id) !== c.order).map((c) => ({ ...c, order: orders.get(c.id)! }))
}

/** Kolejność dla nowej kategorii: na końcu. */
export const nextOrder = (categories: readonly Category[]) => Math.max(0, ...categories.map((c) => c.order)) + 1
