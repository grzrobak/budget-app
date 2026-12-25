import { describe, expect, it } from 'vitest'
import { formatAmount, formatPLN, formatZl, parsePLN, toInputValue } from './money'

// Twarda spacja zamieniona na zwykłą, żeby oczekiwania w testach były czytelne.
const fmt = (grosze: number) => formatPLN(grosze).replace(/ /g, ' ')

describe('formatPLN', () => {
  it('formatuje kwoty z groszami i separatorem tysięcy', () => {
    expect(fmt(123456)).toBe('1 234,56 zł')
    expect(fmt(500000)).toBe('5 000,00 zł')
    expect(fmt(123456789)).toBe('1 234 567,89 zł')
  })

  it('formatuje małe kwoty i zero', () => {
    expect(fmt(0)).toBe('0,00 zł')
    expect(fmt(5)).toBe('0,05 zł')
    expect(fmt(99900)).toBe('999,00 zł')
  })

  it('formatuje kwoty ujemne (zwroty)', () => {
    expect(fmt(-25050)).toBe('-250,50 zł')
    expect(fmt(-123456)).toBe('-1 234,56 zł')
  })

  it('używa twardych spacji', () => {
    expect(formatPLN(123456)).toBe('1 234,56 zł')
  })

  it('odrzuca kwoty niecałkowite', () => {
    expect(() => formatPLN(12.5)).toThrow(RangeError)
  })
})

describe('parsePLN', () => {
  it('parsuje różne zapisy kwot', () => {
    expect(parsePLN('1 234,56')).toBe(123456)
    expect(parsePLN('1234.56')).toBe(123456)
    expect(parsePLN('5000')).toBe(500000)
    expect(parsePLN('12,5')).toBe(1250)
    expect(parsePLN(' 300 zł ')).toBe(30000)
    expect(parsePLN('1 234,56 zł')).toBe(123456)
  })

  it('parsuje kwoty ujemne', () => {
    expect(parsePLN('-250,50')).toBe(-25050)
    expect(parsePLN('-0')).toBe(0)
  })

  it('zwraca null dla niepoprawnych danych', () => {
    expect(parsePLN('')).toBeNull()
    expect(parsePLN('abc')).toBeNull()
    expect(parsePLN('1,234')).toBeNull()
    expect(parsePLN('1,2,3')).toBeNull()
  })

  it('jest odwrotnością formatPLN', () => {
    for (const v of [0, 1, -1, 99, 123456, -987654321]) {
      expect(parsePLN(formatPLN(v))).toBe(v)
    }
  })
})

describe('toInputValue', () => {
  it('formatuje kwotę do pola edycji i parsePLN czyta ją z powrotem', () => {
    expect(toInputValue(123456)).toBe('1234,56')
    expect(toInputValue(-5)).toBe('-0,05')
    expect(toInputValue(0)).toBe('0,00')
    for (const v of [0, 5, -5, 123456, -987654]) expect(parsePLN(toInputValue(v))).toBe(v)
  })
})

describe('formatAmount', () => {
  it('formatuje bez „zł”', () => {
    expect(formatAmount(123456).replace(/\u00a0/g, ' ')).toBe('1 234,56')
    expect(formatAmount(-5050)).toBe('-50,50')
  })
})

describe('formatZl', () => {
  const zl = (grosze: number) => formatZl(grosze).replace(/\u00a0/g, ' ')

  it('pokazuje pełne złote z separatorem tysięcy', () => {
    expect(zl(1234_56)).toBe('1 235 zł')
    expect(zl(-1234_40)).toBe('-1 234 zł')
    expect(zl(0)).toBe('0 zł')
  })

  it('nie pokazuje „-0 zł”', () => {
    expect(zl(-20)).toBe('0 zł')
  })
})
