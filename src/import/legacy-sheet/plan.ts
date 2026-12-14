import type { Grosze } from '../../domain/money'
import { defaultGroupName } from '../../domain/groups'
import type { Accounting, Id, PaymentMethod } from '../../domain/types'
import { guessAccounting, nameKey } from './cells'
import type { ParsedBudget, ParsedSheet, RowKind, SheetReference, SkippedNote, YearMonth } from './parseWorkbook'

export const monthKey = (ym: YearMonth) => `${ym.year}-${String(ym.month).padStart(2, '0')}`

/** Kategoria do utworzenia. Ta sama nazwa (bez wielkości liter i spacji na brzegach) w różnych latach = jedna kategoria. */
export interface CategoryDraft {
  /** `${kind}:${nameKey}` – „karta” wśród wydatków i wśród trackerów to różne kategorie. */
  key: string
  kind: RowKind
  name: string
  /** Wydatki: rozliczenie (obliczenia). */
  accounting: Accounting | null
  /** Wydatki: grupa prezentacji wg domyślnego mapowania nazw (nieznane → „Inne”). */
  groupName: string | null
  /** Wydatki: grupa wybrana w podglądzie (ma pierwszeństwo przed `groupName`). */
  groupId: Id | null
  includeInBalance: boolean | null
  defaultAmount: Grosze
  order: number
  years: number[]
  /** „Aktualna”: jest wierszem (choćby bez kwot) w arkuszu najnowszego importowanego roku. */
  current: boolean
}

export interface EntryDraft extends YearMonth {
  categoryKey: string
  amount: Grosze
  paid: boolean
  method: PaymentMethod | null
  note: string
  includeInBalance: boolean | null
}

export interface SkippedNoteDraft extends SkippedNote {
  sheetName: string
}

export interface ReferenceDraft extends SheetReference {
  sheetName: string
}

export interface ImportPlan {
  /** Wszystkie (rok, miesiąc) z wybranych arkuszy – w trybie „zastąp” ich dane są czyszczone. */
  months: YearMonth[]
  /** Najnowszy importowany rok (największy rok arkusza); `null`, gdy nic nie wybrano. */
  latestYear: number | null
  categories: CategoryDraft[]
  entries: EntryDraft[]
  budgets: ParsedBudget[]
  references: ReferenceDraft[]
  /** Notatki/statusy przy pustej kwocie – nie importowane, pokazywane w raporcie. */
  skippedNotes: SkippedNoteDraft[]
  warnings: string[]
}

/** Grupa arkuszy, które zawierają te same miesiące; użytkownik wybiera, który wygrywa. */
export interface Conflict {
  /** Stały identyfikator grupy (nazwy arkuszy). */
  id: string
  sheets: string[]
  months: YearMonth[]
}

const categoryKey = (kind: RowKind, name: string) => `${kind}:${nameKey(name)}`

const sheetMaxYear = (s: ParsedSheet) => Math.max(...s.months.map((m) => m.year))

/** Miesiące występujące w więcej niż jednym z wybranych arkuszy, pogrupowane po zestawie arkuszy. */
export function findConflicts(sheets: readonly ParsedSheet[]): Conflict[] {
  const owners = new Map<string, { ym: YearMonth; sheets: string[] }>()
  for (const sheet of sheets) {
    for (const m of sheet.months) {
      const key = monthKey(m)
      const o = owners.get(key) ?? { ym: { year: m.year, month: m.month }, sheets: [] }
      o.sheets.push(sheet.name)
      owners.set(key, o)
    }
  }
  const groups = new Map<string, Conflict>()
  for (const { ym, sheets: names } of owners.values()) {
    if (names.length < 2) continue
    const id = JSON.stringify(names)
    const g = groups.get(id) ?? { id, sheets: names, months: [] }
    g.months.push(ym)
    groups.set(id, g)
  }
  for (const g of groups.values()) g.months.sort((a, b) => monthKey(a).localeCompare(monthKey(b)))
  return [...groups.values()]
}

/**
 * Łączy wybrane arkusze w plan importu.
 * `winners`: id konfliktu → nazwa arkusza, który wygrywa (domyślnie pierwszy arkusz z konfliktu).
 */
export function buildImportPlan(
  sheets: readonly ParsedSheet[],
  winners: Readonly<Record<string, string>> = {},
): ImportPlan {
  const warnings: string[] = []
  const usable = sheets.filter((s) => s.months.length > 0)

  // Właściciel każdego miesiąca.
  const owner = new Map<string, string>()
  for (const s of usable) for (const m of s.months) if (!owner.has(monthKey(m))) owner.set(monthKey(m), s.name)
  for (const c of findConflicts(usable)) {
    const winner = winners[c.id] ?? c.sheets[0]!
    for (const m of c.months) owner.set(monthKey(m), winner)
  }
  const owns = (sheet: ParsedSheet, ym: YearMonth) => owner.get(monthKey(ym)) === sheet.name

  // Kategorie: nazwa, kwota domyślna i kolejność z najnowszego arkusza, w którym występują.
  const byRecency = [...usable].sort((a, b) => sheetMaxYear(b) - sheetMaxYear(a))
  const drafts = new Map<string, CategoryDraft>()
  for (const sheet of byRecency) {
    const year = sheetMaxYear(sheet)
    for (const row of sheet.rows) {
      const key = categoryKey(row.kind, row.name)
      const existing = drafts.get(key)
      if (existing) {
        if (!existing.years.includes(year)) existing.years.push(year)
        continue
      }
      drafts.set(key, {
        key,
        kind: row.kind,
        name: row.name.trim(),
        accounting: row.kind === 'expense' ? guessAccounting(row.name) : null,
        groupName: row.kind === 'expense' ? defaultGroupName(row.name) : null,
        groupId: null,
        includeInBalance: row.kind === 'income' ? true : null,
        defaultAmount: row.defaultAmount,
        order: drafts.size + 1,
        years: [year],
        current: false,
      })
    }
  }
  const latestYear = usable.length > 0 ? Math.max(...usable.map(sheetMaxYear)) : null
  for (const d of drafts.values()) {
    d.years.sort((a, b) => b - a)
    d.current = d.years.includes(latestYear!)
  }

  // Wpisy – tylko z arkusza, który „posiada” dany miesiąc.
  const entries = new Map<string, EntryDraft>()
  for (const sheet of usable) {
    for (const row of sheet.rows) {
      const catKey = categoryKey(row.kind, row.name)
      for (const cell of row.cells) {
        if (!owns(sheet, cell)) continue
        const key = `${catKey}|${monthKey(cell)}`
        const prev = entries.get(key)
        if (prev) {
          // Ta sama pozycja dwa razy w jednym arkuszu – sumujemy, żeby podsumowania się zgadzały.
          const msg = `Arkusz „${sheet.name}”: pozycja „${row.name}” występuje kilka razy – kwoty w tych samych miesiącach zsumowane.`
          if (!warnings.includes(msg)) warnings.push(msg)
          prev.amount += cell.amount
          prev.paid = prev.paid && cell.paid
          prev.method = prev.method === cell.method ? prev.method : null
          prev.note = [prev.note, cell.note].filter(Boolean).join('; ')
          continue
        }
        entries.set(key, { categoryKey: catKey, ...cell })
      }
    }
  }

  const budgets = usable.flatMap((s) => s.budgets.filter((b) => owns(s, b)))
  const references = usable.flatMap((s) =>
    s.references.filter((r) => owns(s, r)).map((r) => ({ ...r, sheetName: s.name })),
  )

  const skippedNotes = usable.flatMap((s) =>
    s.skippedNotes.filter((n) => owns(s, n)).map((n) => ({ ...n, sheetName: s.name })),
  )

  const months = [...owner.keys()]
    .sort()
    .map((key) => {
      const [year, month] = key.split('-').map(Number)
      return { year: year!, month: month! }
    })

  return {
    months,
    latestYear,
    categories: [...drafts.values()],
    entries: [...entries.values()],
    budgets,
    references,
    skippedNotes,
    warnings,
  }
}
