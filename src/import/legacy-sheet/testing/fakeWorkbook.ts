import { read, utils, write, type CellObject, type WorkBook } from 'xlsx'

// ---------------------------------------------------------------------------
// Zmyślony skoroszyt o strukturze arkusza właściciela. Wszystkie dane są wymyślone.
// ---------------------------------------------------------------------------

/** Numer seryjny daty Excela (1900). */
const serial = (y: number, m: number) => (Date.UTC(y, m - 1, 1) - Date.UTC(1899, 11, 30)) / 86_400_000

type Row = (string | number | null)[]

function sheet(rows: Row[], patch: Record<string, CellObject> = {}) {
  const ws = utils.aoa_to_sheet(rows)
  // Komórki z datą nagłówka formatujemy jako datę, jak w prawdziwym pliku.
  for (const [addr, cell] of Object.entries(ws)) {
    if (/^[D-Z]1$/.test(addr) && (cell as CellObject).t === 'n') (cell as CellObject).z = 'yyyy-mm-dd'
  }
  Object.assign(ws, patch)
  return ws
}

export function buildFakeWorkbook(): WorkBook {
  const wb = utils.book_new()

  // Bieżący rok: sty–mar; luty w nagłówku jako formuła EDATE.
  utils.book_append_sheet(
    wb,
    sheet(
      [
        ['Plan 2026', null, null, serial(2026, 1), null, serial(2026, 2), null, serial(2026, 3), null],
        ['czynsz', 1200, null, 1200, 'zlecenie', 1200, 'zlecenie', 1200, null],
        ['prąd', 200, null, 180, 'x', -50.5, 'allegro x', 210, 'wakacje'],
        ['Oszczędności Lokata', 1000, null, 1000, 'zlecenie', '1 000,00', null, null, null],
        ['Działalność biuro', 300, null, 300, 'x - faktura', 0, null, 300, null],
        ['karta', 500, null, 450, null, null, null, 500, null],
        [],
        ['Koszty bez oszczędzania', null, null, 1830, null, 1149.5, null, null, null],
        ['Koszty', null, null, 3130, null, 2200, null, 2210, null], // luty ręcznie „poprawiony” w arkuszu
        ['pensja', 8000, null, 8000, null, 8000, null, 8000, null],
        ['800+', 800, null, 800, null, 800, null, 800, null],
        ['Dochód', null, null, 8500, null, 8000, null, null, null],
        ['Zostaje', null, null, null, null, null, null, null, null], // formuły niżej
        ['budżet', 5000, null, 5000, null, 5000, null, 4000, null],
        ['nadwyżka', null, null, 670, null, 850.5, null, null, null],
        ['hipoteka', null, null, 250000, null, 249000, 'nadpłata', null, 'spłacona?'],
        ['karta', null, null, 1200, 'saldo', 900, null, null, null],
        ['PPK'], // wiersz bez żadnej kwoty – konto nadal „aktualne”
        ['wydane z oszczędności', 0, null, 500, 'meble', null, null, -200, 'zwrot'],
      ],
      {
        F1: { t: 'n', v: serial(2026, 2), f: 'EDATE(D1,1)', z: 'yyyy-mm-dd' },
        D9: { t: 'n', v: 3130, f: 'SUM(D2:D6)' },
        // Luty w wierszu „hipoteka” (Excel 16) to formuła (prognoza), nie stan z banku.
        F16: { t: 'n', v: 249000, f: 'D16-1000' },
        // Styczeń: oba przychody wliczane.
        D13: { t: 'n', v: 5670, f: 'SUM(D10:D11)-D9' },
        // Luty: 800+ odejmowany → niewliczany (8 000 − 2 149,50).
        F13: { t: 'n', v: 5850.5, f: 'SUM($F$10:$F$11)-F11-F9' },
        // Marzec: 800+ poza zakresem SUM → niewliczany (8 000 − 2 210).
        H13: { t: 'n', v: 5790, f: 'SUM(H10:H10)-H9' },
      },
    ),
    '2026',
  )

  // Stary arkusz: miesiące w odwrotnej kolejności, bez „Dochód”, „Koszty bez oszczędzania” i „nadwyżka”.
  utils.book_append_sheet(
    wb,
    sheet(
      [
      [null, null, null, serial(2021, 3), null, serial(2021, 2), null, serial(2021, 1), null],
      ['Czynsz ', 1000, null, 1030, 'x', 1020, 'x', 1010, 'x'],
      ['nadpłata dom letni', 2000, null, 2000, null, 2000, null, 2000, null],
      [],
      ['Koszty', null, null, 3030, null, 3020, null, 3010, null],
      ['pensja', 7000, null, 7000, null, 7000, null, '7 000,00', null],
      ['Zostaje', null, null, 3970, null, 3980, null, 3990, null],
      ['budżet', 3000, null, 3000, null, 3000, null, 3000, null],
      ['PPK', null, null, 15000, null, 14000, null, 13000, null],
      ],
      // Zwykła formuła z przychodem – nic się nie zmienia.
      { D7: { t: 'n', v: 3970, f: 'D6-D5' } },
    ),
    'Nowy 2021',
  )

  // Arkusz zaczynający się od maja.
  utils.book_append_sheet(
    wb,
    sheet(
      [
      ['2025', null, null, serial(2025, 5), null, serial(2025, 6), null],
      ['czynsz', 1100, null, 1100, 'zlecenie', 1100, 'zlecenie'],
      [],
      ['Koszty', null, null, 1100, null, 1100, null],
      ['pensja', 7500, null, 7500, null, 7500, null],
      ['Dochód', null, null, 7500, null, 7500, null],
      ['Zostaje', null, null, 6400, null, 6400, null],
      ['budżet', 5000, null, 5000, null, 5000, null],
      ['nadwyżka', null, null, 1400, null, 1400, null],
      ],
      // Formuła przez wiersz „Dochód”, bez odwołania do przychodów – nie da się wnioskować.
      { D7: { t: 'n', v: 6400, f: 'D6-D4' } },
    ),
    '2025',
  )

  // Kopia z tym samym czerwcem 2025 – konflikt.
  utils.book_append_sheet(
    wb,
    sheet([
      [null, null, null, serial(2025, 6), null],
      ['czynsz', 1100, null, 9999, null],
      [],
      ['Koszty', null, null, 9999, null],
      ['Zostaje', null, null, -9999, null],
      ['budżet', 5000, null, 5000, null],
    ]),
    '2025 kopia',
  )

  return wb
}

/** Zapis do .xlsx i odczyt – tak jak plik wybrany z dysku. */
export function roundTrip(wb: WorkBook): WorkBook {
  const data = write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  return read(data, { type: 'array' })
}
