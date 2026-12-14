import { describe, expect, it } from 'vitest'
import { BackupError, backupReminderDue, parseBackup } from './backup'

// Zmyślone dane.
const valid = () => ({
  format: 'budget-app-backup',
  version: 1,
  exportedAt: '2026-12-14T10:00:00.000Z',
  categories: [
    { id: 'c1', name: 'czynsz', kind: 'expense', group: 'regular', defaultAmount: 120000, order: 1, archived: false, updatedAt: 1 },
    { id: 'c2', name: 'pensja', kind: 'income', includeInBalance: true, defaultAmount: 800000, order: 2, archived: false, updatedAt: 1 },
  ],
  entries: [
    { id: 'e1', categoryId: 'c1', year: 2026, month: 1, amount: -5050, paid: true, method: 'manual', note: 'zwrot', updatedAt: 1 },
    { id: 'e2', categoryId: 'c2', year: 2026, month: 1, amount: 800000, paid: false, method: null, note: '', includeInBalance: false, updatedAt: 1 },
  ],
  monthBudgets: [{ id: 'b1', year: 2026, month: 1, amount: 500000, updatedAt: 1 }],
})

describe('parseBackup', () => {
  it('przyjmuje poprawny plik', () => {
    expect(parseBackup(valid())).toEqual(valid())
  })

  it.each([
    ['inny format', (d: ReturnType<typeof valid>) => ({ ...d, format: 'x' })],
    ['inna wersja', (d: ReturnType<typeof valid>) => ({ ...d, version: 2 })],
    ['brak listy', (d: ReturnType<typeof valid>) => ({ ...d, entries: undefined })],
    ['kwota niecałkowita', (d: ReturnType<typeof valid>) => ({ ...d, entries: [{ ...d.entries[0]!, amount: 12.5 }] })],
    ['miesiąc 13', (d: ReturnType<typeof valid>) => ({ ...d, monthBudgets: [{ ...d.monthBudgets[0]!, month: 13 }] })],
    ['zła grupa', (d: ReturnType<typeof valid>) => ({ ...d, categories: [{ ...d.categories[0]!, group: 'x' }, d.categories[1]!] })],
    ['wpis bez kategorii', (d: ReturnType<typeof valid>) => ({ ...d, entries: [{ ...d.entries[0]!, categoryId: 'brak' }] })],
    ['duplikat komórki', (d: ReturnType<typeof valid>) => ({ ...d, entries: [d.entries[0]!, { ...d.entries[0]!, id: 'e9' }] })],
    ['duplikat budżetu', (d: ReturnType<typeof valid>) => ({ ...d, monthBudgets: [d.monthBudgets[0]!, { ...d.monthBudgets[0]!, id: 'b9' }] })],
  ])('odrzuca: %s', (_, mutate) => {
    expect(() => parseBackup(mutate(valid()))).toThrow(BackupError)
  })

  it('odrzuca coś, co nie jest obiektem', () => {
    expect(() => parseBackup(null)).toThrow(BackupError)
    expect(() => parseBackup([])).toThrow(BackupError)
  })
})

describe('backupReminderDue', () => {
  const day = 24 * 60 * 60 * 1000
  const now = Date.UTC(2026, 11, 14)
  it('przypomina, gdy kopii nie było albo minęło ponad 30 dni', () => {
    expect(backupReminderDue(null, now, true)).toBe(true)
    expect(backupReminderDue(now - 31 * day, now, true)).toBe(true)
    expect(backupReminderDue(now - 30 * day, now, true)).toBe(false)
    expect(backupReminderDue(now - day, now, true)).toBe(false)
  })
  it('nie przypomina, gdy nie ma danych', () => {
    expect(backupReminderDue(null, now, false)).toBe(false)
  })
})
