/**
 * Minimalny analizator formuł Excela typu „=SUM(L41:L46)-L42-L20”.
 *
 * Zwraca współczynnik każdej komórki: +1 = dodawana, −1 = odejmowana, 0 = się znosi.
 * Obsługuje: liczby, odwołania (także $L$42 i Arkusz!L42), zakresy, SUM, nawiasy, + i − (także unarne).
 * Inne funkcje, mnożenie, dzielenie itd. → `null` (formuły nie da się bezpiecznie przeanalizować).
 */
export function formulaCoefficients(formula: string): Map<string, number> | null {
  try {
    const parser = new Parser(tokenize(formula.replace(/^=/, '')))
    const result = parser.expr()
    if (!parser.done()) return null
    return result
  } catch {
    return null
  }
}

/** Klucz komórki zgodny z `formulaCoefficients`, np. „L42”. */
export const cellKey = (col: number, row: number) => `${colName(col)}${row + 1}`

function colName(col: number): string {
  let name = ''
  for (let c = col + 1; c > 0; c = Math.floor((c - 1) / 26)) name = String.fromCharCode(65 + ((c - 1) % 26)) + name
  return name
}

function colIndex(name: string): number {
  let n = 0
  for (const ch of name) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

type Token =
  | { t: 'num' }
  | { t: 'ref'; sheet: string | null; col: number; row: number }
  | { t: 'fn'; name: string }
  | { t: 'op'; v: '+' | '-' | '(' | ')' | ',' | ':' }

class Unsupported extends Error {}

const TOKEN = new RegExp(
  [
    String.raw`(?<ws>\s+)`,
    String.raw`(?<num>\d+(?:\.\d+)?(?:E[+-]?\d+)?%?)`,
    String.raw`(?<ref>(?:(?:'(?<qsheet>[^']+)'|(?<sheet>[A-Za-z_][\w.]*))!)?\$?(?<col>[A-Za-z]{1,3})\$?(?<row>\d+))(?![\w(])`,
    String.raw`(?<fn>[A-Za-z_][\w.]*)\s*(?=\()`,
    String.raw`(?<op>[-+(),:])`,
  ].join('|'),
  'y',
)

function tokenize(src: string): Token[] {
  const tokens: Token[] = []
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < src.length) {
    const m = TOKEN.exec(src)
    if (!m?.groups) throw new Unsupported(`Nieobsługiwany znak w formule: ${src.slice(TOKEN.lastIndex)}`)
    const g = m.groups
    if (g.ws) continue
    if (g.num) tokens.push({ t: 'num' })
    else if (g.ref)
      tokens.push({
        t: 'ref',
        sheet: g.qsheet ?? g.sheet ?? null,
        col: colIndex(g.col!.toUpperCase()),
        row: Number(g.row) - 1,
      })
    else if (g.fn) tokens.push({ t: 'fn', name: g.fn.toUpperCase() })
    else tokens.push({ t: 'op', v: g.op as '+' })
  }
  return tokens
}

type Coeffs = Map<string, number>

function add(target: Coeffs, source: Coeffs, sign: number): Coeffs {
  for (const [k, v] of source) target.set(k, (target.get(k) ?? 0) + sign * v)
  return target
}

class Parser {
  private i = 0
  constructor(private readonly tokens: Token[]) {}

  done() {
    return this.i === this.tokens.length
  }

  private peek() {
    return this.tokens[this.i]
  }

  private isOp(v: string) {
    const t = this.peek()
    return t?.t === 'op' && t.v === v
  }

  private expect(v: string) {
    if (!this.isOp(v)) throw new Unsupported(`Oczekiwano „${v}”`)
    this.i++
  }

  /** expr := unary (('+'|'-') unary)* */
  expr(): Coeffs {
    const result = this.unary()
    while (this.isOp('+') || this.isOp('-')) {
      const sign = this.isOp('+') ? 1 : -1
      this.i++
      add(result, this.unary(), sign)
    }
    return result
  }

  /** unary := ('+'|'-') unary | primary */
  private unary(): Coeffs {
    if (this.isOp('-')) {
      this.i++
      return add(new Map(), this.unary(), -1)
    }
    if (this.isOp('+')) {
      this.i++
      return this.unary()
    }
    return this.primary()
  }

  private primary(): Coeffs {
    const t = this.peek()
    if (!t) throw new Unsupported('Niepełna formuła')
    this.i++
    if (t.t === 'num') return new Map()
    if (t.t === 'ref') return this.refOrRange(t)
    if (t.t === 'fn') {
      if (t.name !== 'SUM') throw new Unsupported(`Funkcja ${t.name}`)
      this.expect('(')
      const result: Coeffs = new Map()
      if (!this.isOp(')')) {
        add(result, this.expr(), 1)
        while (this.isOp(',')) {
          this.i++
          add(result, this.expr(), 1)
        }
      }
      this.expect(')')
      return result
    }
    if (t.v === '(') {
      const inner = this.expr()
      this.expect(')')
      return inner
    }
    throw new Unsupported(`Nieoczekiwany „${t.v}”`)
  }

  private refOrRange(start: Extract<Token, { t: 'ref' }>): Coeffs {
    let end = start
    if (this.isOp(':')) {
      this.i++
      const t = this.peek()
      if (t?.t !== 'ref') throw new Unsupported('Niepełny zakres')
      this.i++
      end = t
    }
    const prefix = start.sheet ? `${start.sheet}!` : ''
    const result: Coeffs = new Map()
    for (let c = Math.min(start.col, end.col); c <= Math.max(start.col, end.col); c++) {
      for (let r = Math.min(start.row, end.row); r <= Math.max(start.row, end.row); r++) {
        add(result, new Map([[prefix + cellKey(c, r), 1]]), 1)
      }
    }
    return result
  }
}
