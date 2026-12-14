import { describe, expect, it } from 'vitest'
import { BackupError, backupReminderDue, parseBackup } from './backup'

// Zmyślone dane w bieżącym formacie kopii (v3).
const valid = () => ({
  format: 'budget-app-backup',
  version: 3,
  exportedAt: '2026-12-14T10:00:00.000Z',
  groups: [{ id: 'g-regular', name: 'Dom i media', order: 1, color: '#2f6fb0', updatedAt: 1, deletedAt: null }],
  categories: [
    { id: 'c1', name: 'czynsz', kind: 'expense', accounting: 'regular', groupId: 'g-regular', defaultAmount: 120000, order: 1, archived: false, method: 'standing_order', variable: false, updatedAt: 1, deletedAt: null },
    { id: 'c2', name: 'pensja', kind: 'income', includeInBalance: true, defaultAmount: 800000, order: 2, archived: false, method: 'manual', variable: true, updatedAt: 1, deletedAt: null },
  ],
  entries: [
    { id: 'e1', categoryId: 'c1', year: 2026, month: 1, planned: 120000, amount: -5050, paid: true, method: 'manual', note: 'zwrot', updatedAt: 1, deletedAt: null },
    { id: 'e2', categoryId: 'c2', year: 2026, month: 1, planned: 800000, amount: 800000, paid: false, method: null, note: '', includeInBalance: false, updatedAt: 1, deletedAt: null },
  ],
  monthBudgets: [{ id: 'b1', year: 2026, month: 1, amount: 500000, updatedAt: 1, deletedAt: null }],
  planRules: [
    { id: 'r1', categoryId: 'c1', amount: 120000, frequency: 'monthly', months: [], from: { year: 2026, month: 1 }, to: null, updatedAt: 1, deletedAt: null },
  ],
  accounts: [
    { id: 'a1', name: 'Oszczędności', type: 'savings', flows: [{ categoryId: 'c1', factor: 1 }], monthlyDelta: -1000, updatedAt: 1, deletedAt: null },
  ],
  snapshots: [{ id: 's1', accountId: 'a1', year: 2026, month: 1, value: 100000, updatedAt: 1, deletedAt: null }],
  withdrawals: [{ id: 'w1', accountId: 'a1', year: 2026, month: 2, amount: 50000, note: 'meble', updatedAt: 1, deletedAt: null }],
  goals: [{ id: 'g1', year: 2026, type: 'contributions', categoryId: 'c1', accountId: null, target: 1000000, updatedAt: 1, deletedAt: null }],
  settings: { id: 'settings', safetyBuffer: 250000, updatedAt: 1, deletedAt: null },
})

describe('parseBackup', () => {
  it('przyjmuje poprawny plik', () => {
    expect(parseBackup(valid())).toEqual(valid())
  })

  it.each([
    ['inny format', (d: ReturnType<typeof valid>) => ({ ...d, format: 'x' })],
    ['inna wersja', (d: ReturnType<typeof valid>) => ({ ...d, version: 4 })],
    ['v2 bez grup', (d: ReturnType<typeof valid>) => ({ ...d, version: 2, groups: undefined })],
    ['zły kolor grupy', (d: ReturnType<typeof valid>) => ({ ...d, groups: [{ ...d.groups[0]!, color: 'red' }] })],
    ['kategoria z nieistniejącą grupą', (d: ReturnType<typeof valid>) => ({ ...d, groups: [{ ...d.groups[0]!, id: 'inna' }] })],
    ['złe rozliczenie', (d: ReturnType<typeof valid>) => ({ ...d, categories: [{ ...d.categories[0]!, accounting: 'x' }, d.categories[1]!] })],
    ['brak listy', (d: ReturnType<typeof valid>) => ({ ...d, entries: undefined })],
    ['brak nowych tabel w v3', (d: ReturnType<typeof valid>) => ({ ...d, accounts: undefined })],
    ['kwota niecałkowita', (d: ReturnType<typeof valid>) => ({ ...d, entries: [{ ...d.entries[0]!, amount: 12.5 }] })],
    ['plan niecałkowity', (d: ReturnType<typeof valid>) => ({ ...d, entries: [{ ...d.entries[0]!, planned: 12.5 }] })],
    ['miesiąc 13', (d: ReturnType<typeof valid>) => ({ ...d, monthBudgets: [{ ...d.monthBudgets[0]!, month: 13 }] })],
    ['wpis bez kategorii', (d: ReturnType<typeof valid>) => ({ ...d, entries: [{ ...d.entries[0]!, categoryId: 'brak' }] })],
    ['duplikat komórki', (d: ReturnType<typeof valid>) => ({ ...d, entries: [d.entries[0]!, { ...d.entries[0]!, id: 'e9' }] })],
    ['duplikat budżetu', (d: ReturnType<typeof valid>) => ({ ...d, monthBudgets: [d.monthBudgets[0]!, { ...d.monthBudgets[0]!, id: 'b9' }] })],
    ['duplikat stanu konta', (d: ReturnType<typeof valid>) => ({ ...d, snapshots: [d.snapshots[0]!, { ...d.snapshots[0]!, id: 's9' }] })],
    ['reguła bez kategorii', (d: ReturnType<typeof valid>) => ({ ...d, planRules: [{ ...d.planRules[0]!, categoryId: 'brak' }] })],
    ['wypłata bez konta', (d: ReturnType<typeof valid>) => ({ ...d, withdrawals: [{ ...d.withdrawals[0]!, accountId: 'brak' }] })],
    ['zły zapas', (d: ReturnType<typeof valid>) => ({ ...d, settings: { ...d.settings, safetyBuffer: 12.5 } })],
  ])('odrzuca: %s', (_, mutate) => {
    expect(() => parseBackup(mutate(valid()))).toThrow(BackupError)
  })

  it('kopia v1 (sprzed grup): group → accounting, domyślne grupy, kategorie wg mapowania', () => {
    const { groups: _g, ...v2 } = valid()
    const oszcz = { id: 'c3', name: 'Oszczędności Lokata', kind: 'expense', group: 'savings', defaultAmount: 1, order: 3, archived: false, updatedAt: 1 }
    const v1 = {
      ...v2,
      version: 1,
      categories: [{ ...v2.categories[0], accounting: undefined, groupId: undefined, group: 'regular' }, v2.categories[1], oszcz],
    }
    let n = 0
    const parsed = parseBackup(JSON.parse(JSON.stringify(v1)), () => `new-${++n}`)
    expect(parsed.version).toBe(3)
    expect(parsed.groups.map((g) => g.name)).toContain('Inne')
    const groupName = (id: string) => parsed.groups.find((g) => g.id === id)?.name
    const [czynsz, pensja, osz] = parsed.categories
    expect(czynsz).toMatchObject({ kind: 'expense', accounting: 'regular', method: 'standing_order' })
    expect(czynsz).not.toHaveProperty('group')
    expect(czynsz!.kind === 'expense' && groupName(czynsz!.groupId)).toBe('Inne')
    expect(osz).toMatchObject({ accounting: 'savings', method: 'manual', variable: false })
    expect(osz!.kind === 'expense' && groupName(osz!.groupId)).toBe('Oszczędności')
    expect(pensja).toMatchObject(v2.categories[1]!)
    expect(parsed.entries).toEqual(v2.entries.map((e) => ({ ...e, planned: e.amount, deletedAt: null })))
    // Nowe tabele ze starej kopii są puste, ustawienia domyślne.
    expect(parsed.planRules).toEqual([])
    expect(parsed.accounts).toEqual([])
    expect(parsed.settings.safetyBuffer).toBe(2500_00)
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
