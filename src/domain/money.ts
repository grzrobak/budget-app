/**
 * Kwoty przechowujemy jako liczby całkowite w groszach (1 zł = 100 gr).
 * Typ jest aliasem `number` – nazwa dokumentuje jednostkę.
 */
export type Grosze = number

const NBSP = ' '

/**
 * Formatuje kwotę w groszach jako „1 234,56 zł”.
 * Separator tysięcy i spacja przed „zł” to twarde spacje (U+00A0), żeby kwota nie łamała się w wierszu.
 * Grupujemy też liczby czterocyfrowe (Intl dla pl-PL tego nie robi).
 */
export function formatPLN(grosze: Grosze): string {
  if (!Number.isSafeInteger(grosze)) {
    throw new RangeError(`Kwota musi być całkowitą liczbą groszy, otrzymano: ${grosze}`)
  }
  const sign = grosze < 0 ? '-' : ''
  const abs = Math.abs(grosze)
  const zl = Math.floor(abs / 100)
  const gr = abs % 100
  const zlGrouped = String(zl).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)
  return `${sign}${zlGrouped},${String(gr).padStart(2, '0')}${NBSP}zł`
}

/**
 * Parsuje kwotę wpisaną przez użytkownika („1 234,56”, „-50”, „12.5 zł”) na grosze.
 * Zwraca `null`, gdy tekst nie jest poprawną kwotą.
 */
export function parsePLN(input: string): Grosze | null {
  const cleaned = input
    .replace(/zł/gi, '')
    .replace(/[\s ]/g, '')
    .replace(',', '.')
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned)
  if (!match) return null
  const [, minus, zl = '0', gr = ''] = match
  const value = Number(zl) * 100 + Number(gr.padEnd(2, '0'))
  if (!Number.isSafeInteger(value)) return null
  return minus && value !== 0 ? -value : value
}

/** Kwota do pola edycji: „1234,56” (bez separatora tysięcy i „zł”); `parsePLN` czyta ją z powrotem. */
export function toInputValue(grosze: Grosze): string {
  const sign = grosze < 0 ? '-' : ''
  const abs = Math.abs(grosze)
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`
}

/** Kwota do wyświetlania, w pełnych złotych: „1 235 zł” (grosze pokazujemy tylko w edycji). */
export function formatZl(grosze: Grosze): string {
  const zl = Math.sign(grosze) * Math.round(Math.abs(grosze) / 100)
  return formatPLN(zl === 0 ? 0 : zl * 100).replace(/,00(?=\u00a0zł$)/, '')
}

/** Kwota bez „zł”, np. „1 234,56” (twarde spacje) – do gęstych tabel. */
export function formatAmount(grosze: Grosze): string {
  return formatPLN(grosze).replace(/\u00a0zł$/, '')
}
