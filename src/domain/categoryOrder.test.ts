import { describe, expect, it } from 'vitest'
import { moveCategory, nextOrder } from './categoryOrder'
import type { Category } from './types'

// Zmyślone dane.
const cat = (id: string, order: number, over: Partial<Category> = {}): Category =>
  ({ id, name: id, kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 0, order, archived: false, updatedAt: 0, ...over }) as Category

describe('moveCategory', () => {
  const cats = [cat('a', 1), cat('pensja', 2, { kind: 'income', includeInBalance: true } as Partial<Category>), cat('b', 3), cat('c', 5)]

  it('zamienia z sąsiadem w grupie (pomija inne grupy)', () => {
    const orders = (id: string, dir: -1 | 1) => Object.fromEntries(moveCategory(cats, id, dir).map((c) => [c.id, c.order]))
    expect(orders('b', -1)).toEqual({ a: 3, b: 1 })
    expect(orders('b', 1)).toEqual({ b: 5, c: 3 })
  })

  it('na brzegu grupy nic nie robi', () => {
    expect(moveCategory(cats, 'a', -1)).toEqual([])
    expect(moveCategory(cats, 'c', 1)).toEqual([])
    expect(moveCategory(cats, 'pensja', 1)).toEqual([])
    expect(moveCategory(cats, 'brak', 1)).toEqual([])
  })

  it('zarchiwizowane i aktywne to osobne listy', () => {
    const withArchived = [...cats, cat('old', 4, { archived: true })]
    expect(moveCategory(withArchived, 'c', -1).map((c) => c.id).sort()).toEqual(['b', 'c'])
  })

  it('przy powtarzających się order najpierw numeruje od nowa', () => {
    const dup = [cat('a', 0), cat('b', 0), cat('c', 0)]
    const changed = new Map(moveCategory(dup, 'c', -1).map((c) => [c.id, c.order]))
    const final = dup.map((c) => ({ id: c.id, order: changed.get(c.id) ?? c.order })).sort((x, y) => x.order - y.order)
    expect(final.map((c) => c.id)).toEqual(['a', 'c', 'b'])
    expect(new Set(final.map((c) => c.order)).size).toBe(3)
  })
})

describe('nextOrder', () => {
  it('za ostatnią', () => {
    expect(nextOrder([cat('a', 3), cat('b', 7)])).toBe(8)
    expect(nextOrder([])).toBe(1)
  })
})
