import { describe, expect, it } from 'vitest'
import { monthSummary, paidProgress, yearSummary } from './summary'
import type { Category, Entry, MonthBudget } from './types'

// Zmyślony zestaw danych. Kwoty w groszach.
const categories: Category[] = [
  { id: 'czynsz', name: 'czynsz', kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 120000, order: 1, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'prad', name: 'prąd', kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 20000, order: 2, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'internet', name: 'internet', kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 8000, order: 3, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'kino', name: 'kino', kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 0, order: 4, archived: true, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'oszcz', name: 'oszczędności', kind: 'expense', accounting: 'savings', groupId: 'g-savings', defaultAmount: 100000, order: 5, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'biuro', name: 'działalność biuro', kind: 'expense', accounting: 'business', groupId: 'g-business', defaultAmount: 30000, order: 6, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'pensjaA', name: 'pensja A', kind: 'income', includeInBalance: true, defaultAmount: 800000, order: 7, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'pensjaB', name: 'pensja B', kind: 'income', includeInBalance: true, defaultAmount: 400000, order: 8, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: '800plus', name: '800+', kind: 'income', includeInBalance: false, defaultAmount: 80000, order: 9, archived: false, method: 'manual', variable: false, updatedAt: 0 },
  { id: 'hipoteka', name: 'hipoteka zostało', kind: 'tracker', defaultAmount: 0, order: 10, archived: false, method: 'manual', variable: false, updatedAt: 0 },
]

let seq = 0
const entry = (
  categoryId: string,
  month: number,
  amount: number,
  paid = false,
  method: Entry['method'] = null,
  year = 2026,
): Entry => ({ id: `e${++seq}`, categoryId, year, month, planned: amount, amount, paid, method, note: '', updatedAt: 0 })

// Marzec 2026
const march: Entry[] = [
  entry('czynsz', 3, 120000, true, 'standing_order'), //  1 200,00 zapłacone
  entry('prad', 3, -15000, true, 'manual'), //           -150,00 zwrot, zapłacone
  entry('internet', 3, 8000), //                           80,00 niezapłacone
  entry('kino', 3, 0), //                                   0,00 pusta komórka
  entry('oszcz', 3, 100000, true, 'standing_order'), //  1 000,00 oszczędności
  entry('biuro', 3, 30000, true, 'manual'), //          300,00 działalność
  entry('pensjaA', 3, 800000), //                        8 000,00 wliczana
  entry('pensjaB', 3, 400000), //                        4 000,00 wliczana
  entry('800plus', 3, 80000), //                           800,00 NIE wliczana
  entry('hipoteka', 3, 25000000), //                   250 000,00 tracker
]

// Kwiecień 2026
const april: Entry[] = [
  entry('czynsz', 4, 120000), //  1 200,00 niezapłacone
  entry('pensjaA', 4, 800000), // 8 000,00
]

// Wpisy z innego roku – yearSummary(2026) ma je pominąć.
const otherYear: Entry[] = [entry('czynsz', 3, 999900, true, 'manual', 2025), entry('pensjaA', 3, 111100, false, null, 2025)]

const budgets: MonthBudget[] = [
  { id: 'b3', year: 2026, month: 3, amount: 500000, updatedAt: 0 },
  { id: 'b4', year: 2026, month: 4, amount: 500000, updatedAt: 0 },
  { id: 'b-old', year: 2025, month: 3, amount: 300000, updatedAt: 0 },
]

describe('monthSummary', () => {
  // Koszty                  = 1200 − 150 + 80 + 0 + 1000 + 300 = 2 430,00
  // Koszty bez oszczędzania = 1200 − 150 + 80 + 0              = 1 130,00
  // Przychody wliczane      = 8000 + 4000 (bez 800+)           = 12 000,00
  // Dochód                  = 12 000 − 300                     = 11 700,00
  // Zostaje                 = 12 000 − 2 430                   = 9 570,00
  // Nadwyżka                = 9 570 − 5 000                    = 4 570,00
  it('liczy podsumowanie miesiąca według wzorów arkusza', () => {
    expect(monthSummary(march, categories, 500000)).toEqual({
      koszty: 243000,
      kosztyBezOszczedzania: 113000,
      dochod: 1170000,
      zostaje: 957000,
      budzet: 500000,
      nadwyzka: 457000,
    })
  })

  it('zwrot z ujemną kwotą pomniejsza koszty', () => {
    const bezZwrotu = monthSummary(march.filter((e) => e.categoryId !== 'prad'), categories, 500000)
    expect(bezZwrotu.koszty).toBe(258000)
    expect(bezZwrotu.kosztyBezOszczedzania).toBe(128000)
  })

  it('przychód z includeInBalance = false nie wpływa na wynik', () => {
    const bez800 = monthSummary(march.filter((e) => e.categoryId !== '800plus'), categories, 500000)
    expect(bez800).toEqual(monthSummary(march, categories, 500000))
  })

  it('includeInBalance wpisu ma pierwszeństwo przed kategorią', () => {
    const base = monthSummary(march, categories, 500000)
    // Pensja B (4 000,00) wyłączona na poziomie wpisu → przychody wliczane 8 000,00
    const bezPensjiB = march.map((e) => (e.categoryId === 'pensjaB' ? { ...e, includeInBalance: false } : e))
    expect(monthSummary(bezPensjiB, categories, 500000)).toMatchObject({
      dochod: base.dochod - 400000,
      zostaje: base.zostaje - 400000,
      nadwyzka: base.nadwyzka - 400000,
      koszty: base.koszty,
    })
    // 800+ (kategoria: nie wliczany) włączony na poziomie wpisu → +800,00
    const z800 = march.map((e) => (e.categoryId === '800plus' ? { ...e, includeInBalance: true } : e))
    expect(monthSummary(z800, categories, 500000).zostaje).toBe(base.zostaje + 80000)
    // null = jak w kategorii
    const nulle = march.map((e) => ({ ...e, includeInBalance: null }))
    expect(monthSummary(nulle, categories, 500000)).toEqual(base)
  })

  it('trackery nie wpływają na wynik', () => {
    const bezTrackera = monthSummary(march.filter((e) => e.categoryId !== 'hipoteka'), categories, 500000)
    expect(bezTrackera).toEqual(monthSummary(march, categories, 500000))
  })

  it('pomija wpisy nieznanych kategorii', () => {
    const z = monthSummary([...march, entry('usunieta', 3, 123400)], categories, 500000)
    expect(z).toEqual(monthSummary(march, categories, 500000))
  })

  it('pusty miesiąc bez budżetu daje same zera', () => {
    expect(monthSummary([], categories, 0)).toEqual({
      koszty: 0,
      kosztyBezOszczedzania: 0,
      dochod: 0,
      zostaje: 0,
      budzet: 0,
      nadwyzka: 0,
    })
  })

  it('ujemna nadwyżka, gdy budżet przekracza to, co zostaje', () => {
    // Kwiecień: Zostaje = 8 000 − 1 200 = 6 800; budżet 7 000 → nadwyżka −200,00
    expect(monthSummary(april, categories, 700000).nadwyzka).toBe(-20000)
  })
})

describe('yearSummary', () => {
  const all = [...march, ...april, ...otherYear]
  const summary = yearSummary(2026, all, categories, budgets)

  it('zwraca 12 miesięcy z poprawnymi wartościami', () => {
    expect(summary.months).toHaveLength(12)
    expect(summary.months[2]).toEqual(monthSummary(march, categories, 500000))
    // Kwiecień: koszty 1 200; dochód 8 000; zostaje 6 800; nadwyżka 1 800
    expect(summary.months[3]).toEqual({
      koszty: 120000,
      kosztyBezOszczedzania: 120000,
      dochod: 800000,
      zostaje: 680000,
      budzet: 500000,
      nadwyzka: 180000,
    })
    expect(summary.months[0]).toEqual(monthSummary([], categories, 0))
  })

  // Sumy: koszty 2 430 + 1 200 = 3 630; bez oszcz. 1 130 + 1 200 = 2 330;
  // dochód 11 700 + 8 000 = 19 700; zostaje 9 570 + 6 800 = 16 370;
  // budżet 5 000 + 5 000 = 10 000; nadwyżka 4 570 + 1 800 = 6 370
  it('liczy sumy roczne i pomija inne lata', () => {
    expect(summary.total).toEqual({
      koszty: 363000,
      kosztyBezOszczedzania: 233000,
      dochod: 1970000,
      zostaje: 1637000,
      budzet: 1000000,
      nadwyzka: 637000,
    })
  })
})

describe('paidProgress', () => {
  // Zapłacone: czynsz 1 200, prąd −150, oszczędności 1 000, działalność biuro 300 → 4 pozycje, 2 350,00
  // Niezapłacone: internet 80 → 1 pozycja (pusta komórka „kino” i przychody/trackery pominięte)
  it('liczy zapłacone i niezapłacone wydatki w miesiącu', () => {
    expect(paidProgress(march, categories)).toEqual({
      paid: { count: 4, amount: 235000 },
      unpaid: { count: 1, amount: 8000 },
    })
  })

  it('pusty miesiąc', () => {
    expect(paidProgress([], categories)).toEqual({
      paid: { count: 0, amount: 0 },
      unpaid: { count: 0, amount: 0 },
    })
  })
})
