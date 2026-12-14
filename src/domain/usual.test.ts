import { describe, expect, it } from 'vitest'
import { deviation, monthlyTotals, usualStats } from './usual'

describe('usualStats – „zwykle”', () => {
  it('liczy średnią, min i max, pomijając miesiące bez danych', () => {
    expect(usualStats([100, null, 300, 200])).toEqual({ average: 200, min: 100, max: 300, months: 3 })
  })

  it('pusta historia to zera', () => {
    expect(usualStats([null, null])).toEqual({ average: 0, min: 0, max: 0, months: 0 })
    expect(usualStats([])).toEqual({ average: 0, min: 0, max: 0, months: 0 })
  })

  it('zaokrągla średnią do grosza', () => {
    expect(usualStats([100, 101]).average).toBe(101) // 100,5 → 101
  })
})

describe('monthlyTotals – historia 12 miesięcy', () => {
  const e = (year: number, month: number, amount: number) => ({ year, month, amount })

  it('zwraca sumy miesiąca chronologicznie, brak wpisów = null', () => {
    const entries = [e(2025, 12, 100), e(2025, 12, 50), e(2026, 2, 300), e(2026, 3, 999)]
    const totals = monthlyTotals(entries, { year: 2026, month: 3 }, 3)
    expect(totals).toEqual([150, null, 300]) // grudzień, styczeń (brak), luty
  })

  it('miesiąc z wpisami sumującymi się do zera to 0, nie null', () => {
    expect(monthlyTotals([e(2026, 1, 100), e(2026, 1, -100)], { year: 2026, month: 3 }, 3)).toEqual([null, 0, null])
  })
})

describe('deviation – odchylenie', () => {
  it('wykrywa wartość > 1,3 × zwykle i różnicę ≥ 300 zł', () => {
    expect(deviation(1400_00, 1000_00)).toMatchObject({ deviates: true, excess: 400_00 })
    expect(deviation(1300_00, 1000_00).deviates).toBe(false) // dokładnie 1,3× to jeszcze nie odchylenie
    expect(deviation(1250_00, 1000_00).deviates).toBe(false) // różnica < 300 zł
    expect(deviation(900_00, 1000_00).deviates).toBe(false) // poniżej zwykle
  })

  it('przy braku historii duża wartość jest odchyleniem', () => {
    expect(deviation(299_99, 0).deviates).toBe(false)
    expect(deviation(300_00, 0).deviates).toBe(true)
  })
})
