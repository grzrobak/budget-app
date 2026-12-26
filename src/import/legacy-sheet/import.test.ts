import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { BudgetDatabase } from '../../data/dexie/db'
import { DexieBudgetRepository } from '../../data/dexie/DexieBudgetRepository'
import type { Category } from '../../domain/types'
import { archivePlan } from './archive'
import { applyImport } from './apply'
import { guessAccounting, guessAccountType, parseAmountCell, parseStatus } from './cells'
import { parseWorkbook, type ParsedRow, type ParsedSheet } from './parseWorkbook'
import { buildImportPlan, findConflicts, type ImportPlan, keepAccountSettings } from './plan'
import { compareAccountForecasts, compareWithSheet } from './validate'
import { buildFakeWorkbook, roundTrip } from './testing/fakeWorkbook'

const today = { year: 2026, month: 2 }
const parsed = parseWorkbook(roundTrip(buildFakeWorkbook()), { today })
const byName = (name: string) => parsed.find((s) => s.name === name)!
const row = (s: ParsedSheet, kind: ParsedRow['kind'], name: string) =>
  s.rows.find((r) => r.kind === kind && r.name.trim() === name)!
const cell = (r: ParsedRow, year: number, month: number) => r.cells.find((c) => c.year === year && c.month === month)

// ---------------------------------------------------------------------------

describe('parseAmountCell', () => {
  it('liczby, tekst w polskim formacie, puste i nie-kwoty', () => {
    expect(parseAmountCell(1234.56)).toBe(123456)
    expect(parseAmountCell(0.1 + 0.2)).toBe(30)
    expect(parseAmountCell('27 755,40')).toBe(2775540)
    expect(parseAmountCell('27 755,40')).toBe(2775540)
    expect(parseAmountCell('-50,5')).toBe(-5050)
    expect(parseAmountCell(0)).toBe(0)
    expect(parseAmountCell(null)).toBeNull()
    expect(parseAmountCell('  ')).toBeNull()
    expect(parseAmountCell('?')).toBeUndefined()
  })
})

describe('parseStatus', () => {
  it.each([
    ['zlecenie', { paid: true, method: 'standing_order', note: '' }],
    ['Zlecenie ', { paid: true, method: 'standing_order', note: '' }],
    ['x', { paid: true, method: 'manual', note: '' }],
    ['X', { paid: true, method: 'manual', note: '' }],
    ['allegro x', { paid: true, method: 'manual', note: 'allegro' }],
    ['x - karta graficzna', { paid: true, method: 'manual', note: 'karta graficzna' }],
    ['prezent x, zwrot', { paid: true, method: 'manual', note: 'prezent, zwrot' }],
    ['wakacje', { paid: false, method: null, note: 'wakacje' }],
    ['xbox', { paid: false, method: null, note: 'xbox' }],
    ['taxi', { paid: false, method: null, note: 'taxi' }],
    ['przegląd auta', { paid: false, method: null, note: 'przegląd auta' }],
    [null, { paid: false, method: null, note: '' }],
  ])('„%s”', (input, expected) => {
    expect(parseStatus(input)).toEqual(expected)
  })
})

describe('guessAccounting', () => {
  it('przypisuje rozliczenie po początku nazwy', () => {
    expect(guessAccounting('nadpłata dom letni')).toBe('savings')
    expect(guessAccounting('Oszczędności Lokata')).toBe('savings')
    expect(guessAccounting('konsolidacja nadpłata')).toBe('savings')
    expect(guessAccounting('na pekao')).toBe('savings')
    expect(guessAccounting(' Działalność biuro')).toBe('business')
    expect(guessAccounting('działalność usługi')).toBe('business')
    expect(guessAccounting('czynsz')).toBe('regular')
    expect(guessAccounting('konsolidacja')).toBe('regular')
    expect(guessAccounting('nadpłata konsolidacji')).toBe('savings')
  })
})

describe('guessAccountType', () => {
  it('po nazwie: kredyty, oszczędności, inne (bez wielkości liter i polskich znaków)', () => {
    expect(guessAccountType('hipoteka')).toBe('loan')
    expect(guessAccountType('Kredyt samochodowy')).toBe('loan')
    expect(guessAccountType('pożyczone od rodziny')).toBe('loan')
    expect(guessAccountType('Oszczędności lokata')).toBe('savings')
    expect(guessAccountType('konto w PEKAO')).toBe('savings')
    expect(guessAccountType('PPK')).toBe('savings')
    expect(guessAccountType('gotówka')).toBe('other')
  })
})

describe('parseWorkbook', () => {
  it('odczytuje miesiące z dat w wierszu 1 (także z formuły EDATE)', () => {
    expect(byName('2026').months).toEqual([
      { year: 2026, month: 1, amountCol: 3 },
      { year: 2026, month: 2, amountCol: 5 },
      { year: 2026, month: 3, amountCol: 7 },
    ])
  })

  it('obsługuje odwróconą kolejność miesięcy', () => {
    const s = byName('Nowy 2021')
    expect(s.months.map((m) => m.month)).toEqual([3, 2, 1])
    const czynsz = row(s, 'expense', 'Czynsz')
    expect(cell(czynsz, 2021, 1)?.amount).toBe(101000)
    expect(cell(czynsz, 2021, 3)?.amount).toBe(103000)
  })

  it('obsługuje arkusz zaczynający się od maja', () => {
    expect(byName('2025').months.map((m) => [m.year, m.month])).toEqual([
      [2025, 5],
      [2025, 6],
    ])
  })

  it('rozpoznaje sekcje po etykietach', () => {
    const kinds = (s: ParsedSheet) => s.rows.map((r) => `${r.kind}:${r.name.trim()}`)
    expect(kinds(byName('2026'))).toEqual([
      'expense:czynsz',
      'expense:prąd',
      'expense:Oszczędności Lokata',
      'expense:Działalność biuro',
      'expense:karta',
      'income:pensja',
      'income:800+',
      'tracker:hipoteka',
      'tracker:karta',
      'tracker:PPK',
      'tracker:wydane z oszczędności',
    ])
    expect(byName('2026').rows.find((r) => r.name === 'PPK')?.cells).toEqual([])
    // Brak „Dochód” → przychody do „Zostaje”; brak „nadwyżka” → trackery poniżej „budżet”.
    expect(kinds(byName('Nowy 2021'))).toEqual(['expense:Czynsz', 'expense:nadpłata dom letni', 'income:pensja', 'tracker:PPK'])
  })

  it('parsuje kwoty tekstowe w polskim formacie', () => {
    expect(cell(row(byName('2026'), 'expense', 'Oszczędności Lokata'), 2026, 2)?.amount).toBe(100000)
    expect(cell(row(byName('Nowy 2021'), 'income', 'pensja'), 2021, 1)?.amount).toBe(700000)
  })

  it('pusta komórka to brak wpisu, zero to zero', () => {
    const s = byName('2026')
    expect(cell(row(s, 'expense', 'Oszczędności Lokata'), 2026, 3)).toBeUndefined()
    expect(cell(row(s, 'expense', 'karta'), 2026, 2)).toBeUndefined()
    expect(cell(row(s, 'expense', 'Działalność biuro'), 2026, 2)).toMatchObject({ amount: 0, paid: false })
  })

  it('statusy i notatki', () => {
    const s = byName('2026')
    expect(cell(row(s, 'expense', 'czynsz'), 2026, 2)).toMatchObject({ paid: true, method: 'standing_order' })
    expect(cell(row(s, 'expense', 'prąd'), 2026, 2)).toEqual({
      year: 2026,
      month: 2,
      amount: -5050,
      paid: true,
      method: 'manual',
      note: 'allegro',
      formula: false,
      includeInBalance: null,
    })
    expect(cell(row(s, 'expense', 'prąd'), 2026, 3)).toMatchObject({ paid: false, method: null, note: 'wakacje' })
    expect(cell(row(s, 'expense', 'Działalność biuro'), 2026, 1)).toMatchObject({ paid: true, method: 'manual', note: 'faktura' })
  })

  it('miesiące przed bieżącym z kwotą są zapłacone (poza trackerami)', () => {
    const s = byName('2026')
    expect(cell(row(s, 'expense', 'karta'), 2026, 1)).toMatchObject({ paid: true, method: null })
    expect(cell(row(s, 'income', 'pensja'), 2026, 1)).toMatchObject({ paid: true })
    expect(cell(row(s, 'income', 'pensja'), 2026, 2)).toMatchObject({ paid: false })
    expect(cell(row(s, 'tracker', 'hipoteka'), 2026, 1)).toMatchObject({ paid: false, amount: 25000000 })
    expect(cell(row(s, 'tracker', 'hipoteka'), 2026, 2)).toMatchObject({ note: 'nadpłata' })
  })

  it('odróżnia wartość wpisaną od formuły', () => {
    const s = byName('2026')
    expect(cell(row(s, 'tracker', 'hipoteka'), 2026, 1)).toMatchObject({ amount: 25000000, formula: false })
    expect(cell(row(s, 'tracker', 'hipoteka'), 2026, 2)).toMatchObject({ amount: 24900000, formula: true })
    expect(cell(row(s, 'expense', 'czynsz'), 2026, 1)).toMatchObject({ formula: false })
  })

  it('zapamiętuje policzone wartości podsumowań i budżet', () => {
    const s = byName('2026')
    expect(s.references.find((r) => r.month === 1)?.values).toEqual({
      kosztyBezOszczedzania: 183000,
      koszty: 313000,
      dochod: 850000,
      zostaje: 567000,
      nadwyzka: 67000,
    })
    expect(s.references.find((r) => r.month === 3)?.values).toEqual({ koszty: 221000, zostaje: 579000 })
    expect(s.budgets.map((b) => [b.month, b.amount])).toEqual([
      [1, 500000],
      [2, 500000],
      [3, 400000],
    ])
  })

  it('zbiera notatki przy pustej kwocie zamiast je gubić', () => {
    expect(byName('2026').skippedNotes).toEqual([
      { kind: 'tracker', rowName: 'hipoteka', year: 2026, month: 3, address: 'I16', text: 'spłacona?' },
    ])
  })

  describe('wliczanie przychodów według formuły „Zostaje”', () => {
    const s = byName('2026')
    const pensja = row(s, 'income', 'pensja')
    const plus = row(s, 'income', '800+')

    it('przychód odejmowany w formule → includeInBalance = false', () => {
      // F13: =SUM($F$10:$F$11)-F11-F9
      expect(cell(plus, 2026, 2)?.includeInBalance).toBe(false)
      expect(cell(pensja, 2026, 2)?.includeInBalance).toBeNull()
    })

    it('przychód poza zakresem SUM → includeInBalance = false', () => {
      // H13: =SUM(H10:H10)-H9
      expect(cell(plus, 2026, 3)?.includeInBalance).toBe(false)
      expect(cell(pensja, 2026, 3)?.includeInBalance).toBeNull()
    })

    it('przychód wliczany w formule → bez zmian (jak w kategorii)', () => {
      // D13: =SUM(D10:D11)-D9
      expect(cell(plus, 2026, 1)?.includeInBalance).toBeNull()
    })

    it('działa w każdym arkuszu', () => {
      // „Nowy 2021”, D7: =D6-D5 – pensja wliczana
      expect(cell(row(byName('Nowy 2021'), 'income', 'pensja'), 2021, 3)?.includeInBalance).toBeNull()
    })

    it('formuła bez odwołań do przychodów → bez zmian, z ostrzeżeniem', () => {
      const s2025 = byName('2025')
      expect(cell(row(s2025, 'income', 'pensja'), 2025, 5)?.includeInBalance).toBeNull()
      expect(s2025.warnings.some((w) => w.includes('nie odwołuje się wprost do przychodów') && w.includes('D7'))).toBe(true)
    })
  })
})

describe('buildImportPlan', () => {
  const plan = buildImportPlan(parsed)
  const draft = (key: string) => plan.categories.find((c) => c.key === key)

  it('łączy tę samą nazwę z różnych lat w jedną kategorię', () => {
    expect(plan.categories.filter((c) => c.key === 'expense:czynsz')).toHaveLength(1)
    expect(draft('expense:czynsz')).toMatchObject({ name: 'czynsz', defaultAmount: 120000, years: [2026, 2025, 2021] })
  })

  it('„karta” jako wydatek to kategoria, a wiersz informacyjny o tej samej nazwie – konto', () => {
    expect(draft('expense:karta')?.kind).toBe('expense')
    expect(plan.accounts.find((a) => a.name === 'karta')).toMatchObject({ type: 'other' })
  })

  it('zgaduje rozliczenie i grupę (mapowanie bez wielkości liter, nieznane → „Inne”); przychody wliczane', () => {
    const view = (key: string) => [draft(key)?.accounting, draft(key)?.groupName]
    expect(view('expense:oszczędności lokata')).toEqual(['savings', 'Oszczędności'])
    expect(view('expense:nadpłata dom letni')).toEqual(['savings', 'Kredyt'])
    expect(view('expense:działalność biuro')).toEqual(['business', 'Działalność'])
    expect(view('expense:prąd')).toEqual(['regular', 'Dom i media'])
    expect(view('expense:karta')).toEqual(['regular', 'Wydatki bieżące'])
    expect(view('expense:czynsz')).toEqual(['regular', 'Inne'])
    expect(draft('expense:prąd')?.groupId).toBeNull()
    expect(draft('income:800+')).toMatchObject({ accounting: null, groupName: null, includeInBalance: true })
  })

  it('wiersze informacyjne → konta: wartość wpisana to stan, formuła to prognoza', () => {
    const hipoteka = plan.accounts.find((a) => a.name === 'hipoteka')!
    expect(hipoteka.type).toBe('loan')
    expect(hipoteka.snapshots).toEqual([{ year: 2026, month: 1, value: 25000000 }])
    expect(hipoteka.forecast).toEqual([{ year: 2026, month: 2, value: 24900000 }])
    expect(plan.accounts.find((a) => a.name === 'karta')).toMatchObject({
      type: 'other',
      snapshots: [
        { year: 2026, month: 1, value: 120000 },
        { year: 2026, month: 2, value: 90000 },
      ],
    })
    // Ten sam wiersz z różnych lat (i bez kwot w 2026) to jedno konto.
    expect(plan.accounts.find((a) => a.name === 'PPK')).toMatchObject({ type: 'savings', years: [2026, 2021] })
  })

  it('„wydane z oszczędności” → wypłaty, domyślnie na koncie oszczędności', () => {
    expect(plan.withdrawals).toEqual([
      { year: 2026, month: 1, amount: 50000, note: 'meble', sheetName: '2026', rowName: 'wydane z oszczędności' },
      { year: 2026, month: 3, amount: -20000, note: 'zwrot', sheetName: '2026', rowName: 'wydane z oszczędności' },
    ])
    expect(plan.withdrawalAccountKey).toBe('account:ppk')
  })

  it('wykrywa konflikt miesięcy między arkuszami', () => {
    const conflicts = findConflicts(parsed)
    expect(conflicts).toEqual([{ id: expect.any(String), sheets: ['2025', '2025 kopia'], months: [{ year: 2025, month: 6 }] }])
  })

  it('w konflikcie domyślnie wygrywa pierwszy arkusz, można wybrać inny', () => {
    const juneCzynsz = (p: ImportPlan) =>
      p.entries.filter((e) => e.categoryKey === 'expense:czynsz' && e.year === 2025 && e.month === 6)
    expect(juneCzynsz(plan).map((e) => e.amount)).toEqual([110000])

    const [conflict] = findConflicts(parsed)
    const other = buildImportPlan(parsed, { [conflict!.id]: '2025 kopia' })
    expect(juneCzynsz(other).map((e) => e.amount)).toEqual([999900])
    expect(other.references.filter((r) => r.year === 2025 && r.month === 6).map((r) => r.sheetName)).toEqual(['2025 kopia'])
    // Maj należy tylko do „2025”.
    expect(other.entries.some((e) => e.categoryKey === 'income:pensja' && e.year === 2025 && e.month === 5)).toBe(true)
  })

  it('przenosi includeInBalance wpisów i pominięte notatki z wygrywających arkuszy', () => {
    const plus = plan.entries.filter((e) => e.categoryKey === 'income:800+').map((e) => [e.month, e.includeInBalance])
    expect(plus).toEqual([
      [1, null],
      [2, false],
      [3, false],
    ])
    expect(plan.skippedNotes).toEqual([
      { sheetName: '2026', kind: 'tracker', rowName: 'hipoteka', year: 2026, month: 3, address: 'I16', text: 'spłacona?' },
    ])
  })

  it('importuje tylko wybrane arkusze', () => {
    const only2021 = buildImportPlan([byName('Nowy 2021')])
    expect(new Set(only2021.entries.map((e) => e.year))).toEqual(new Set([2021]))
    expect(only2021.categories.map((c) => c.key)).toEqual([
      'expense:czynsz',
      'expense:nadpłata dom letni',
      'income:pensja',
    ])
    expect(only2021.accounts.map((a) => a.name)).toEqual(['PPK'])
  })
})

describe('applyImport + compareWithSheet', () => {
  async function importAndCompare(plan: ImportPlan) {
    const db = new BudgetDatabase(`import-${Math.random()}`)
    const repo = new DexieBudgetRepository(db)
    const result = await applyImport(plan, repo, 'replace')
    const categories = await repo.listCategories()
    const entries = (await Promise.all(result.years.map((y) => repo.listEntries(y)))).flat()
    const budgets = (await Promise.all(result.years.map((y) => repo.listMonthBudgets(y)))).flat()
    const accounts = await repo.listAccounts()
    const snapshots = (await Promise.all(result.years.map((y) => repo.listSnapshots(y)))).flat()
    const withdrawals = (await Promise.all(result.years.map((y) => repo.listWithdrawals(y)))).flat()
    const report = compareWithSheet(plan.references, categories, entries, budgets)
    await db.delete()
    return { result, report, categories, accounts, snapshots, withdrawals }
  }

  it('zapisuje dane i pokazuje tylko faktyczne różnice względem arkusza', async () => {
    const { result, report } = await importAndCompare(buildImportPlan(parsed))
    expect(result).toMatchObject({
      mode: 'replace',
      categoriesCreated: 8,
      categoriesUpdated: 0,
      categoriesKept: 0,
      deleted: { entries: 0, budgets: 0 },
      accountsCreated: 3,
      accountsUpdated: 0,
      snapshots: 6,
      withdrawals: 2,
      years: [2021, 2025, 2026],
    })
    // 2026: 5 + 5 + 2, 2021: 3 × 2, 2025: 2 × 4
    expect(report.compared).toBe(26)
    // Luty 2026: arkusz ma ręcznie wpisane 2 200,00, my liczymy 1200 − 50,50 + 1000 + 0 = 2 149,50.
    expect(report.differences).toEqual([
      { year: 2026, month: 2, sheetName: '2026', field: 'koszty', sheet: 220000, ours: 214950, diff: -5050 },
    ])
  })

  it('includeInBalance z formuły trafia do bazy i zgadza się z „Zostaje” arkusza', async () => {
    const { report } = await importAndCompare(buildImportPlan(parsed))
    // Bez wyłączenia 800+ w lutym i marcu byłyby tu różnice w Dochód/Zostaje/Nadwyżka.
    expect(report.differences.filter((d) => d.field !== 'koszty')).toEqual([])
  })

  it('zmiana includeInBalance w podglądzie wpływa na zapis i walidację', async () => {
    const plan = buildImportPlan(parsed)
    plan.categories.find((c) => c.key === 'income:800+')!.includeInBalance = false
    const { report, categories } = await importAndCompare(plan)
    expect(categories.find((c) => c.name === '800+')).toMatchObject({ kind: 'income', includeInBalance: false })
    const jan = report.differences.filter((d) => d.year === 2026 && d.month === 1)
    expect(jan.map((d) => [d.field, d.diff])).toEqual([
      ['dochod', -80000],
      ['zostaje', -80000],
      ['nadwyzka', -80000],
    ])
  })

  it.each(['append', 'replace'] as const)('ponowny import (%s) nie dubluje danych', async (mode) => {
    const db = new BudgetDatabase(`reimport-${Math.random()}`)
    const repo = new DexieBudgetRepository(db)
    const plan = buildImportPlan(parsed)
    await applyImport(plan, repo, mode)
    const again = await applyImport(plan, repo, mode)
    expect(again).toMatchObject(
      mode === 'append'
        ? { categoriesCreated: 0, categoriesUpdated: 8, accountsCreated: 0, accountsUpdated: 3, withdrawals: 0 }
        : { categoriesCreated: 0, categoriesKept: 8, accountsCreated: 0, accountsUpdated: 3, withdrawals: 2 },
    )
    expect(await repo.listCategories()).toHaveLength(8)
    expect(await repo.listEntries(2026)).toHaveLength(plan.entries.filter((e) => e.year === 2026).length)
    expect(await repo.listAccounts()).toHaveLength(3)
    expect(await repo.listSnapshots(2026)).toHaveLength(3)
    expect(await repo.listWithdrawals(2026)).toHaveLength(2)
    await db.delete()
  })
})

describe('compareAccountForecasts – prognoza salda konta', () => {
  it('zgadza się z formułą arkusza, gdy stała zmiana i przepływy są ustawione', () => {
    const plan = buildImportPlan(parsed)
    const hipoteka = plan.accounts.find((a) => a.name === 'hipoteka')!
    expect(
      compareAccountForecasts([{ ...hipoteka, monthlyDelta: -1000_00 }], plan.entries, plan.withdrawals, plan.withdrawalAccountKey),
    ).toEqual([])
  })

  it('ponowny import zachowuje ustawienia prognozy z aplikacji, także pozycję spoza arkusza', async () => {
    const db = new BudgetDatabase(`keep-${Math.random()}`)
    const repo = new DexieBudgetRepository(db)
    const plan = buildImportPlan(parsed)
    await applyImport(plan, repo, 'replace')
    const groups = await repo.listGroups()
    const extra = await repo.saveCategory({
      name: 'dopłata z aplikacji', kind: 'expense', accounting: 'savings', groupId: groups[0]!.id,
      defaultAmount: 0, order: 99, archived: false,
    })
    const saved = (await repo.listAccounts()).find((a) => a.name === 'hipoteka')!
    const flows = [{ categoryId: extra.id, factor: -1 }]
    await repo.saveAccount({ id: saved.id, name: saved.name, type: 'loan', monthlyDelta: -700_00, flows })

    const accounts = keepAccountSettings(plan.accounts, await repo.listAccounts(), await repo.listCategories())
    await applyImport({ ...plan, accounts }, repo, 'replace')
    expect((await repo.listAccounts()).find((a) => a.name === 'hipoteka')).toMatchObject({ monthlyDelta: -700_00, flows })
    await db.delete()
  })

  it('pokazuje różnicę między prognozą a wartością formuły', () => {
    const plan = buildImportPlan(parsed)
    const hipoteka = plan.accounts.find((a) => a.name === 'hipoteka')!
    expect(compareAccountForecasts([hipoteka], plan.entries, plan.withdrawals, plan.withdrawalAccountKey)).toEqual([
      {
        accountKey: hipoteka.key,
        accountName: 'hipoteka',
        year: 2026,
        month: 2,
        sheet: 24900000,
        forecast: 25000000,
        diff: 100000,
      },
    ])
  })

  it('przepływ kategorii zmienia prognozę', () => {
    const plan = buildImportPlan(parsed)
    const hipoteka = plan.accounts.find((a) => a.name === 'hipoteka')!
    const withdrawalPlan = { ...hipoteka, flows: [{ categoryKey: 'expense:czynsz', factor: -1 }] }
    const diffs = compareAccountForecasts([withdrawalPlan], plan.entries, plan.withdrawals, plan.withdrawalAccountKey)
    // W lutym 2026 czynsz to 1200 zł, więc prognoza spada o 120 000 gr względem poprzedniego testu.
    expect(diffs[0]).toMatchObject({ forecast: 25000000 - 120000, diff: 100000 - 120000 })
  })
})

describe('tryb „Zastąp dane z importowanych miesięcy”', () => {
  it('plan zawiera wszystkie miesiące z wybranych arkuszy', () => {
    expect(buildImportPlan(parsed).months.map((m) => `${m.year}-${m.month}`)).toEqual([
      '2021-1',
      '2021-2',
      '2021-3',
      '2025-5',
      '2025-6',
      '2026-1',
      '2026-2',
      '2026-3',
    ])
    expect(buildImportPlan([byName('2025')]).months).toEqual([
      { year: 2025, month: 5 },
      { year: 2025, month: 6 },
    ])
  })

  async function seeded() {
    const db = new BudgetDatabase(`replace-${Math.random()}`)
    let clock = 1000
    const repo = new DexieBudgetRepository(db, { now: () => clock++ })
    // Istniejące dane użytkownika (zmyślone).
    const groups = await repo.listGroups() // domyślne grupy nowej bazy
    const groupId = (name: string) => groups.find((g) => g.name === name)!.id
    const czynsz = await repo.saveCategory({ name: 'Czynsz', kind: 'expense', accounting: 'savings', groupId: groupId('Kredyt'), defaultAmount: 99900, order: 50, archived: false })
    const parking = await repo.saveCategory({ name: 'parking', kind: 'expense', accounting: 'regular', groupId: groupId('Samochód'), defaultAmount: 5000, order: 51, archived: false })
    const e = (categoryId: string, year: number, month: number, amount: number) =>
      ({ categoryId, year, month, amount, paid: false, method: null, note: 'ręcznie' }) as const
    await repo.upsertEntries([
      e(parking.id, 2026, 2, 5000), // importowany miesiąc → zniknie
      e(czynsz.id, 2026, 2, 1), // importowany miesiąc → zastąpiony
      e(parking.id, 2026, 12, 5000), // nieimportowany → zostaje
      e(czynsz.id, 2025, 1, 2), // nieimportowany (arkusz 2025 to maj–cze) → zostaje
    ])
    await repo.setMonthBudget(2026, 2, 1) // importowany → zastąpiony
    await repo.setMonthBudget(2026, 12, 4500) // nieimportowany → zostaje
    return { db, repo, czynsz, parking, groupId }
  }

  it('liczy dane do usunięcia tylko w importowanych miesiącach', async () => {
    const { db, repo } = await seeded()
    expect(await repo.countMonthsData(buildImportPlan(parsed).months)).toEqual({ entries: 2, budgets: 1 })
    await db.delete()
  })

  it('czyści tylko importowane miesiące i nie rusza istniejących kategorii', async () => {
    const { db, repo, czynsz, parking, groupId } = await seeded()
    const plan = buildImportPlan(parsed)
    // Zmiany w podglądzie: dotyczą tylko nowych kategorii.
    Object.assign(plan.categories.find((c) => c.key === 'expense:czynsz')!, { accounting: 'business', groupId: groupId('Rodzina') })
    Object.assign(plan.categories.find((c) => c.key === 'expense:prąd')!, { accounting: 'business', groupId: groupId('Samochód') })

    const result = await applyImport(plan, repo, 'replace')
    expect(result).toMatchObject({ categoriesCreated: 7, categoriesKept: 1, categoriesUpdated: 0, deleted: { entries: 2, budgets: 1 } })

    const categories = await repo.listCategories()
    // Istniejące kategorie bez zmian (także updatedAt), także te spoza pliku.
    expect(categories.find((c) => c.id === czynsz.id)).toEqual(czynsz)
    expect(categories.find((c) => c.id === parking.id)).toEqual(parking)
    // Nowe – z ustawieniami z podglądu.
    expect(categories.find((c) => c.name === 'prąd')).toMatchObject({ kind: 'expense', accounting: 'business', groupId: groupId('Samochód') })
    // Bez zmian w podglądzie – grupa wg mapowania.
    expect(categories.find((c) => c.name === 'nadpłata dom letni')).toMatchObject({ accounting: 'savings', groupId: groupId('Kredyt') })
    expect(categories.find((c) => c.name === 'Działalność biuro')).toMatchObject({ accounting: 'business', groupId: groupId('Działalność') })

    const entries2026 = await repo.listEntries(2026)
    // Luty: tylko dane z pliku; czynsz zapisany pod istniejącą kategorią.
    const feb = entries2026.filter((x) => x.month === 2)
    expect(feb.some((x) => x.categoryId === parking.id)).toBe(false)
    expect(feb.find((x) => x.categoryId === czynsz.id)).toMatchObject({ amount: 120000, note: '' })
    expect(feb).toHaveLength(plan.entries.filter((x) => x.year === 2026 && x.month === 2).length)
    // Nieimportowane miesiące nietknięte.
    expect(entries2026.filter((x) => x.month === 12).map((x) => [x.categoryId, x.amount])).toEqual([[parking.id, 5000]])
    expect((await repo.listEntries(2025)).filter((x) => x.month === 1).map((x) => x.amount)).toEqual([2])
    expect((await repo.listMonthBudgets(2026)).map((b) => [b.month, b.amount])).toEqual([
      [1, 500000],
      [2, 500000],
      [3, 400000],
      [12, 4500],
    ])
    await db.delete()
  })

  it('„Dodaj do istniejących” zostawia ręczne wpisy w importowanych miesiącach', async () => {
    const { db, repo, parking, czynsz, groupId } = await seeded()
    const plan = buildImportPlan(parsed)
    Object.assign(plan.categories.find((c) => c.key === 'expense:prąd')!, { groupId: groupId('Samochód') })
    const result = await applyImport(plan, repo, 'append')
    expect(result.deleted).toBeNull()
    const cats = await repo.listCategories()
    // Istniejąca kategoria bez wyboru w podglądzie zostaje w swojej grupie (mapowanie dałoby „Inne”).
    expect(cats.find((c) => c.id === czynsz.id)).toMatchObject({ groupId: groupId('Kredyt') })
    // Wybór w podglądzie wygrywa.
    expect(cats.find((c) => c.name === 'prąd')).toMatchObject({ groupId: groupId('Samochód') })
    expect((await repo.listEntries(2026)).some((x) => x.categoryId === parking.id && x.month === 2)).toBe(true)
    await db.delete()
  })
})

describe('archiwizacja po imporcie', () => {
  const cat = (name: string, kind: Category['kind'], archived: boolean, id = name): Category =>
    ({ id, name, kind, archived, defaultAmount: 0, order: 1, updatedAt: 0, ...(kind === 'expense' ? { accounting: 'regular', groupId: 'g' } : kind === 'income' ? { includeInBalance: true } : {}) }) as Category

  it('aktualna = wiersz w arkuszu najnowszego roku, także bez kwot', () => {
    const plan = buildImportPlan(parsed)
    expect(plan.latestYear).toBe(2026)
    const current = (key: string) => plan.categories.find((c) => c.key === key)?.current
    expect(current('expense:czynsz')).toBe(true)
    expect(current('income:800+')).toBe(true)
    expect(current('expense:nadpłata dom letni')).toBe(false) // tylko w 2021
    // Wiersz informacyjny bez kwot (PPK w 2026) to nadal konto – ma dane z 2021.
    expect(plan.accounts.find((a) => a.name === 'PPK')?.years).toEqual([2026, 2021])
    // Najnowszy importowany rok zależy od wyboru arkuszy.
    const old = buildImportPlan([byName('Nowy 2021')])
    expect(old.latestYear).toBe(2021)
    expect(old.categories.every((c) => c.current)).toBe(true)
  })

  it('listy do archiwizacji i przywrócenia; kategorie spoza pliku też; używane później – nie', () => {
    const plan = buildImportPlan(parsed)
    const existing = [
      cat('PPK', 'tracker', true), // stary wiersz informacyjny (teraz konto), już zarchiwizowany → bez zmian
      cat('Czynsz', 'expense', false), // aktualna → bez zmian
      cat('parking', 'expense', false), // spoza pliku → archiwizuj
      cat('stare', 'expense', true), // już zarchiwizowana → bez zmian
      cat('rower', 'expense', false), // spoza pliku, ale wpisy w 2027 → zostaje
    ]
    const result = archivePlan(plan, existing, new Set(['rower']))
    expect(result.toRestore).toEqual([])
    expect(result.toArchive.map((c) => [c.key, c.categoryId])).toEqual([
      ['expense:nadpłata dom letni', null], // nowa z importu, tylko w 2021
      ['expense:parking', 'parking'],
    ])
  })

  it('zapis: archiwizuje i przywraca tylko wybrane (także w trybie „zastąp”)', async () => {
    const db = new BudgetDatabase(`archive-${Math.random()}`)
    const repo = new DexieBudgetRepository(db)
    const groups = await repo.listGroups()
    const base = { kind: 'expense' as const, accounting: 'regular' as const, groupId: groups[0]!.id, defaultAmount: 0, order: 1 }
    const parking = await repo.saveCategory({ ...base, name: 'parking', archived: false })
    const rower = await repo.saveCategory({ ...base, name: 'rower', archived: false })
    const ppk = await repo.saveCategory({ name: 'PPK', kind: 'tracker', defaultAmount: 0, order: 2, archived: true })

    const result = await applyImport(buildImportPlan(parsed), repo, 'replace', {
      archive: ['expense:nadpłata dom letni', 'expense:parking'], // „rower” odznaczony w podglądzie
      restore: ['tracker:ppk'],
    })
    expect([result.archived, result.restored]).toEqual([2, 1])
    const byId = new Map((await repo.listCategories()).map((c) => [c.id, c]))
    expect(byId.get(parking.id)!.archived).toBe(true)
    expect(byId.get(rower.id)!.archived).toBe(false)
    expect(byId.get(ppk.id)!.archived).toBe(false)
    expect([...byId.values()].find((c) => c.name === 'nadpłata dom letni')!.archived).toBe(true)
    expect([...byId.values()].find((c) => c.name === 'czynsz')!.archived).toBe(false)
    await db.delete()
  })
})
