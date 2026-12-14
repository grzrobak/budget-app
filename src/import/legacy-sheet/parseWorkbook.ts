import { SSF, utils, type CellObject, type WorkBook, type WorkSheet } from 'xlsx'
import type { Grosze } from '../../domain/money'
import type { MonthSummary } from '../../domain/summary'
import type { Month, PaymentMethod } from '../../domain/types'
import { labelKey, parseAmountCell, parseStatus, type CellValue } from './cells'
import { cellKey, formulaCoefficients } from './formula'

export type RowKind = 'expense' | 'income' | 'tracker'

/** Wartości podsumowań policzone przez arkusz – tylko do walidacji. */
export type ReferenceField = Exclude<keyof MonthSummary, 'budzet'>

export interface YearMonth {
  year: number
  month: Month
}

export interface MonthColumn extends YearMonth {
  /** Indeks kolumny kwoty (0 = A); status/notatka jest w kolumnie obok. */
  amountCol: number
}

export interface ParsedCell extends YearMonth {
  amount: Grosze
  paid: boolean
  method: PaymentMethod | null
  note: string
  /** Czy komórka kwoty to formuła (prognoza arkusza), a nie wpisana wartość. */
  formula: boolean
  /** Tylko przychody: `false`, gdy formuła „Zostaje” w tym miesiącu pomija ten wiersz; `null` = jak w kategorii. */
  includeInBalance: boolean | null
}

/** Status/notatka przy pustej kwocie – wpis nie powstaje, ale tekst pokazujemy w raporcie. */
export interface SkippedNote extends YearMonth {
  kind: RowKind
  rowName: string
  /** Adres komórki statusu/notatki, np. „E16”. */
  address: string
  text: string
}

export interface ParsedRow {
  kind: RowKind
  name: string
  defaultAmount: Grosze
  /** Numer wiersza w arkuszu (od 1) – do komunikatów. */
  rowNumber: number
  cells: ParsedCell[]
}

export interface ParsedBudget extends YearMonth {
  amount: Grosze
}

export interface SheetReference extends YearMonth {
  values: Partial<Record<ReferenceField, Grosze>>
}

export interface ParsedSheet {
  name: string
  months: MonthColumn[]
  rows: ParsedRow[]
  budgets: ParsedBudget[]
  references: SheetReference[]
  skippedNotes: SkippedNote[]
  warnings: string[]
}

type Label = ReferenceField | 'budget'

const LABELS: Record<string, Label> = {
  [labelKey('Koszty bez oszczędzania')]: 'kosztyBezOszczedzania',
  [labelKey('Koszty')]: 'koszty',
  [labelKey('Dochód')]: 'dochod',
  [labelKey('Zostaje')]: 'zostaje',
  [labelKey('nadwyżka')]: 'nadwyzka',
  [labelKey('budżet')]: 'budget',
}

const FIRST_MONTH_COL = 3 // D

function cellAt(ws: WorkSheet, r: number, c: number): CellObject | undefined {
  return ws[utils.encode_cell({ r, c })] as CellObject | undefined
}

/** Wartość komórki; dla formuł SheetJS zwraca policzoną (zapisaną w pliku) wartość. Błędy (#N/A…) → undefined. */
function valueAt(ws: WorkSheet, r: number, c: number): CellValue {
  const cell = cellAt(ws, r, c)
  if (!cell || cell.t === 'z') return null
  if (cell.t === 'e') return undefined
  return cell.v as CellValue
}

function textAt(ws: WorkSheet, r: number, c: number): string {
  const v = valueAt(ws, r, c)
  return v === null || v === undefined ? '' : String(v).trim()
}

/** Rok i miesiąc z komórki nagłówka (data, numer seryjny daty Excela albo tekst z datą). */
export function headerYearMonth(value: CellValue): YearMonth | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { year: value.getFullYear(), month: value.getMonth() + 1 }
  }
  if (typeof value === 'number' && value > 0) {
    const d = SSF.parse_date_code(value)
    return d ? { year: d.y, month: d.m } : null
  }
  if (typeof value === 'string') {
    const iso = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?/.exec(value.trim())
    if (iso) return valid(Number(iso[1]), Number(iso[2]))
    const pl = /^\d{1,2}[./](\d{1,2})[./](\d{4})/.exec(value.trim())
    if (pl) return valid(Number(pl[2]), Number(pl[1]))
  }
  return null
}

const valid = (year: number, month: number): YearMonth | null =>
  month >= 1 && month <= 12 ? { year, month } : null

const isPast = (ym: YearMonth, today: YearMonth) =>
  ym.year < today.year || (ym.year === today.year && ym.month < today.month)

export interface ParseOptions {
  /** Bieżący miesiąc: wcześniejsze miesiące z kwotą traktujemy jako zapłacone. */
  today: YearMonth
}

export function parseSheet(name: string, ws: WorkSheet, { today }: ParseOptions): ParsedSheet {
  const result: ParsedSheet = { name, months: [], rows: [], budgets: [], references: [], skippedNotes: [], warnings: [] }
  const ref = ws['!ref']
  if (!ref) {
    result.warnings.push('Arkusz jest pusty.')
    return result
  }
  const range = utils.decode_range(ref)
  const warn = (msg: string) => result.warnings.push(msg)

  // Kolumny miesięcy: D1, F1, H1… – rok i miesiąc z daty, nie z pozycji kolumny.
  const seen = new Set<string>()
  for (let c = FIRST_MONTH_COL; c <= range.e.c; c += 2) {
    const raw = valueAt(ws, 0, c)
    if (raw === null || raw === '') continue
    const ym = headerYearMonth(raw)
    const addr = utils.encode_cell({ r: 0, c })
    if (!ym) {
      warn(`Komórka ${addr}: „${String(raw)}” nie jest datą – kolumna pominięta.`)
      continue
    }
    const key = `${ym.year}-${ym.month}`
    if (seen.has(key)) {
      warn(`Komórka ${addr}: miesiąc ${key} występuje drugi raz – kolumna pominięta.`)
      continue
    }
    seen.add(key)
    result.months.push({ ...ym, amountCol: c })
  }
  if (result.months.length === 0) {
    warn('Nie znaleziono kolumn miesięcy (dat w wierszu 1) – arkusz pominięty.')
    return result
  }

  // Etykiety sekcji w kolumnie A.
  const labelRows = new Map<Label, number>()
  for (let r = 1; r <= range.e.r; r++) {
    const label = LABELS[labelKey(textAt(ws, r, 0))]
    if (label && !labelRows.has(label)) labelRows.set(label, r)
  }
  for (const missing of (['koszty', 'dochod', 'zostaje', 'nadwyzka', 'budget'] as Label[]).filter((l) => !labelRows.has(l))) {
    warn(`Brak wiersza „${labelName(missing)}”.`)
  }

  const readCells = (r: number, kind: RowKind): ParsedCell[] => {
    const cells: ParsedCell[] = []
    for (const m of result.months) {
      const rawAmount = valueAt(ws, r, m.amountCol)
      const amount = parseAmountCell(rawAmount)
      const status = parseStatus(valueAt(ws, r, m.amountCol + 1))
      const addr = utils.encode_cell({ r, c: m.amountCol })
      if (amount === undefined) {
        warn(`Komórka ${addr}: „${String(rawAmount ?? '#BŁĄD')}” nie jest kwotą – pominięta.`)
        continue
      }
      if (amount === null) {
        const text = textAt(ws, r, m.amountCol + 1)
        if (text) {
          result.skippedNotes.push({
            kind,
            rowName: textAt(ws, r, 0),
            year: m.year,
            month: m.month,
            address: utils.encode_cell({ r, c: m.amountCol + 1 }),
            text,
          })
        }
        continue
      }
      const paid = status.paid || (kind !== 'tracker' && amount !== 0 && isPast(m, today))
      cells.push({
        year: m.year,
        month: m.month,
        amount,
        paid,
        method: status.method,
        note: status.note,
        formula: Boolean(cellAt(ws, r, m.amountCol)?.f),
        includeInBalance: null,
      })
    }
    return cells
  }

  const readRow = (r: number, kind: RowKind) => {
    const name = textAt(ws, r, 0)
    const def = parseAmountCell(valueAt(ws, r, 1))
    if (def === undefined) warn(`Wiersz ${r + 1} („${name}”): kwota domyślna w kolumnie B nie jest liczbą – przyjęto 0.`)
    result.rows.push({ kind, name, defaultAmount: def ?? 0, rowNumber: r + 1, cells: readCells(r, kind) })
  }

  const assigned = new Set<number>()
  const labelRowSet = new Set(labelRows.values())
  const isEmpty = (r: number) => textAt(ws, r, 0) === ''

  // Wydatki: od wiersza 2 do pierwszego pustego wiersza (albo pierwszej etykiety).
  let r = 1
  for (; r <= range.e.r && !isEmpty(r) && !labelRowSet.has(r); r++) {
    readRow(r, 'expense')
    assigned.add(r)
  }

  // Przychody: między „Koszty” a „Dochód” (albo „Zostaje”).
  const koszty = labelRows.get('koszty')
  const incomeEnd = labelRows.get('dochod') ?? labelRows.get('zostaje')
  if (koszty !== undefined && incomeEnd !== undefined) {
    for (let i = koszty + 1; i < incomeEnd; i++) {
      if (isEmpty(i) || labelRowSet.has(i)) continue
      readRow(i, 'income')
      assigned.add(i)
    }
  } else {
    warn('Nie da się ustalić sekcji przychodów (brak „Koszty” albo „Dochód”/„Zostaje”).')
  }

  // Trackery: poniżej „nadwyżka” (albo „budżet”).
  const trackerStart = labelRows.get('nadwyzka') ?? labelRows.get('budget')
  if (trackerStart !== undefined) {
    for (let i = trackerStart + 1; i <= range.e.r; i++) {
      if (isEmpty(i) || labelRowSet.has(i)) continue
      readRow(i, 'tracker')
      assigned.add(i)
    }
  }

  // Wiersze etykiet: budżet → MonthBudget, reszta → wartości referencyjne do walidacji.
  const refs = new Map<string, SheetReference>()
  for (const [label, row] of labelRows) {
    assigned.add(row)
    for (const m of result.months) {
      const amount = parseAmountCell(valueAt(ws, row, m.amountCol))
      if (amount === null || amount === undefined) continue
      if (label === 'budget') {
        result.budgets.push({ year: m.year, month: m.month, amount })
      } else {
        const key = `${m.year}-${m.month}`
        const entry = refs.get(key) ?? { year: m.year, month: m.month, values: {} }
        entry.values[label] = amount
        refs.set(key, entry)
      }
    }
  }
  result.references = [...refs.values()]

  applyBalanceFormula(ws, result, labelRows.get('zostaje'))

  for (let i = 1; i <= range.e.r; i++) {
    if (!assigned.has(i) && !isEmpty(i)) warn(`Wiersz ${i + 1} („${textAt(ws, i, 0)}”) poza rozpoznanymi sekcjami – pominięty.`)
  }

  return result
}

/**
 * Formuła „Zostaje” w każdym miesiącu mówi, które przychody naprawdę wliczały się do bilansu.
 * Przychód odejmowany w formule (np. „=SUM(L41:L46)-L42”) albo spoza zakresu SUM → includeInBalance = false.
 * Gdy formuła nie odwołuje się wprost do żadnego przychodu albo jest zbyt złożona – nic nie zmieniamy.
 */
function applyBalanceFormula(ws: WorkSheet, sheet: ParsedSheet, zostajeRow: number | undefined) {
  if (zostajeRow === undefined) return
  const incomes = sheet.rows.filter((r) => r.kind === 'income')
  if (incomes.length === 0) return
  const noIncomeRefs: string[] = []
  const unsupported: string[] = []

  for (const m of sheet.months) {
    const cell = cellAt(ws, zostajeRow, m.amountCol)
    if (!cell?.f) continue
    const addr = utils.encode_cell({ r: zostajeRow, c: m.amountCol })
    const coeffs = formulaCoefficients(cell.f)
    if (!coeffs) {
      unsupported.push(addr)
      continue
    }
    const coeff = (row: ParsedRow) => coeffs.get(cellKey(m.amountCol, row.rowNumber - 1)) ?? 0
    if (!incomes.some((row) => coeff(row) > 0)) {
      noIncomeRefs.push(addr)
      continue
    }
    for (const row of incomes) {
      if (coeff(row) > 0) continue
      const c = row.cells.find((x) => x.year === m.year && x.month === m.month)
      if (c) c.includeInBalance = false
    }
  }

  if (unsupported.length > 0) {
    sheet.warnings.push(
      `Nie udało się przeanalizować formuły „Zostaje” (${unsupported.join(', ')}) – wliczanie przychodów jak w kategorii.`,
    )
  }
  if (noIncomeRefs.length > 0) {
    sheet.warnings.push(
      `Formuła „Zostaje” nie odwołuje się wprost do przychodów (${noIncomeRefs.join(', ')}) – wliczanie przychodów jak w kategorii.`,
    )
  }
}

function labelName(label: Label): string {
  return {
    koszty: 'Koszty',
    kosztyBezOszczedzania: 'Koszty bez oszczędzania',
    dochod: 'Dochód',
    zostaje: 'Zostaje',
    nadwyzka: 'nadwyżka',
    budget: 'budżet',
  }[label]
}

export function parseWorkbook(wb: WorkBook, options: ParseOptions): ParsedSheet[] {
  return wb.SheetNames.map((name) => parseSheet(name, wb.Sheets[name]!, options))
}
