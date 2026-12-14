import { describe, expect, it } from 'vitest'
import { categoryNameError, nameKey } from './names'

// Zmyślone dane.
describe('nameKey', () => {
  it('bez wielkości liter i nadmiarowych spacji', () => {
    expect(nameKey('  Oszczędności   Lokata ')).toBe('oszczędności lokata')
  })
})

describe('categoryNameError', () => {
  const cats = [
    { id: '1', kind: 'expense', name: 'Czynsz' },
    { id: '2', kind: 'income', name: 'premia' },
  ]
  it('pusta nazwa i duplikat w tym samym rodzaju', () => {
    expect(categoryNameError(cats, 'expense', '   ')).toBe('Podaj nazwę.')
    expect(categoryNameError(cats, 'expense', ' czynsz ')).toBe('Pozycja „Czynsz” już istnieje.')
  })
  it('ta sama kategoria, inny rodzaj albo nowa nazwa – w porządku', () => {
    expect(categoryNameError(cats, 'expense', 'CZYNSZ', '1')).toBeNull()
    expect(categoryNameError(cats, 'income', 'czynsz')).toBeNull()
    expect(categoryNameError(cats, 'expense', 'prąd')).toBeNull()
  })
})
