import { describe, expect, it } from 'vitest'
import { compareYearMonth, fromMonthOrdinal, monthOrdinal, shiftYearMonth } from './yearMonth'

describe('rok-miesiąc', () => {
  it('numeruje miesiące kolejno', () => {
    expect(monthOrdinal({ year: 2026, month: 1 })).toBe(2026 * 12)
    expect(fromMonthOrdinal(2026 * 12)).toEqual({ year: 2026, month: 1 })
    expect(fromMonthOrdinal(2026 * 12 + 12)).toEqual({ year: 2027, month: 1 })
  })

  it('porównuje i przesuwa', () => {
    expect(compareYearMonth({ year: 2026, month: 12 }, { year: 2027, month: 1 })).toBe(-1)
    expect(compareYearMonth({ year: 2026, month: 3 }, { year: 2026, month: 3 })).toBe(0)
    expect(shiftYearMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 })
    expect(shiftYearMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 })
    expect(shiftYearMonth({ year: 2026, month: 6 }, 0)).toEqual({ year: 2026, month: 6 })
  })
})
