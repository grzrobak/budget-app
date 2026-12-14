import { describe, expect, it } from 'vitest'
import { cellKey, formulaCoefficients } from './formula'

const coeffs = (f: string) => {
  const m = formulaCoefficients(f)
  return m && Object.fromEntries([...m].filter(([, v]) => v !== 0))
}

describe('formulaCoefficients', () => {
  it('SUM z odjętym wierszem', () => {
    expect(coeffs('SUM(L41:L46)-L42')).toEqual({ L41: 1, L43: 1, L44: 1, L45: 1, L46: 1 })
    expect(formulaCoefficients('SUM(L41:L46)-L42')!.get('L42')).toBe(0)
  })

  it('odwołania bezwzględne, „=”, spacje i nawiasy', () => {
    expect(coeffs('=SUM($D$10:$D$11) - ($D$9 + D20)')).toEqual({ D10: 1, D11: 1, D9: -1, D20: -1 })
  })

  it('kilka argumentów SUM, liczby i unarny minus', () => {
    expect(coeffs('SUM(D10,D12:D13)+100.5-D9')).toEqual({ D10: 1, D12: 1, D13: 1, D9: -1 })
    expect(coeffs('-D9+D10')).toEqual({ D9: -1, D10: 1 })
    expect(coeffs('D10+2,5')).toBeNull() // przecinek poza SUM
  })

  it('odwołania do innych arkuszy mają osobny klucz', () => {
    expect(coeffs("D10-'Stary arkusz'!D10-Arkusz2!D11")).toEqual({ D10: 1, 'Stary arkusz!D10': -1, 'Arkusz2!D11': -1 })
  })

  it('nieobsługiwane formuły → null', () => {
    expect(formulaCoefficients('D10*2')).toBeNull()
    expect(formulaCoefficients('IF(D10>0,D10,0)')).toBeNull()
    expect(formulaCoefficients('SUM(D10:D11')).toBeNull()
  })

  it('cellKey', () => {
    expect(cellKey(0, 0)).toBe('A1')
    expect(cellKey(11, 41)).toBe('L42')
    expect(cellKey(26, 9)).toBe('AA10')
  })
})
