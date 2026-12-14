import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { read } from 'xlsx'
import { repository } from '../../data'
import { formatPLN } from '../../domain/money'
import { ACCOUNTING_LABELS, ACCOUNTING_ORDER } from '../../domain/groups'
import type { Accounting, Category, Group } from '../../domain/types'
import type { MonthsDataCount } from '../../data/repository'
import { downloadBackup } from '../../ui/backupActions'
import { archivePlan, type ArchiveCandidate } from './archive'
import { applyImport, draftGroupId, type ImportMode, type ImportResult } from './apply'
import { nameKey } from './cells'
import { parseWorkbook, type ParsedSheet } from './parseWorkbook'
import { buildImportPlan, findConflicts, type CategoryDraft, type ImportPlan, type SkippedNoteDraft } from './plan'
import { compareWithSheet, FIELD_LABELS, type ValidationReport } from './validate'
import { monthLabel } from '../../ui/months'

type Override = Partial<Pick<CategoryDraft, 'accounting' | 'groupId' | 'includeInBalance'>>

interface Done {
  result: ImportResult
  report: ValidationReport
  skippedNotes: SkippedNoteDraft[]
}

export default function LegacySheetImportScreen() {
  const [fileName, setFileName] = useState<string | null>(null)
  const [sheets, setSheets] = useState<ParsedSheet[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [winners, setWinners] = useState<Record<string, string>>({})
  const [overrides, setOverrides] = useState<Record<string, Override>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [mode, setMode] = useState<ImportMode>('replace')
  /** Potwierdzenie trybu „zastąp”: ile danych zostanie usuniętych. */
  const [confirm, setConfirm] = useState<MonthsDataCount | null>(null)
  /** Kategorie, które już są w bazie, po kluczu (rodzaj:nazwa). */
  const [existing, setExisting] = useState<Map<string, Category>>(new Map())
  const [groups, setGroups] = useState<Group[]>([])
  /** Lata, w których kategoria ma wpisy – do ochrony kategorii używanych po najnowszym importowanym roku. */
  const [entryYears, setEntryYears] = useState<{ categoryId: string; year: number }[]>([])
  const [archiveUnused, setArchiveUnused] = useState(true)
  /** Pozycje odznaczone na listach archiwizacji / przywracania. */
  const [archiveSkip, setArchiveSkip] = useState<Set<string>>(new Set())

  useEffect(() => {
    Promise.all([repository.listCategories(), repository.listGroups(), repository.exportAll()])
      .then(([cats, gs, all]) => {
        setExisting(new Map(cats.map((c) => [`${c.kind}:${nameKey(c.name)}`, c])))
        setGroups(gs)
        setEntryYears(all.entries.map((e) => ({ categoryId: e.categoryId, year: e.year })))
      })
      .catch((e: unknown) => setError(String(e)))
  }, [done])

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setError(null)
    setDone(null)
    setConfirm(null)
    setWinners({})
    setOverrides({})
    setArchiveUnused(true)
    setArchiveSkip(new Set())
    try {
      // Plik jest czytany lokalnie – nie opuszcza przeglądarki.
      const wb = read(await file.arrayBuffer(), { type: 'array' })
      const now = new Date()
      const parsed = parseWorkbook(wb, { today: { year: now.getFullYear(), month: now.getMonth() + 1 } })
      setFileName(file.name)
      setSheets(parsed)
      setSelected(new Set(parsed.filter((s) => s.months.length > 0).map((s) => s.name)))
    } catch (err) {
      setError(`Nie udało się odczytać pliku: ${String(err)}`)
      setSheets([])
    }
  }

  const chosen = useMemo(() => sheets.filter((s) => selected.has(s.name)), [sheets, selected])
  const conflicts = useMemo(() => findConflicts(chosen), [chosen])
  const plan: ImportPlan = useMemo(() => {
    const p = buildImportPlan(chosen, winners)
    return { ...p, categories: p.categories.map((c) => ({ ...c, ...overrides[c.key] })) }
  }, [chosen, winners, overrides])

  const archive = useMemo(() => {
    const usedAfter = new Set(
      entryYears.filter((e) => plan.latestYear !== null && e.year > plan.latestYear).map((e) => e.categoryId),
    )
    return archivePlan(plan, [...existing.values()], usedAfter)
  }, [plan, existing, entryYears])
  const archiveSelection = {
    archive: archiveUnused ? archive.toArchive.filter((c) => !archiveSkip.has(c.key)).map((c) => c.key) : [],
    restore: archiveUnused ? archive.toRestore.filter((c) => !archiveSkip.has(c.key)).map((c) => c.key) : [],
  }
  const toggleSkip = (key: string) =>
    setArchiveSkip((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const toggleSheet = (name: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })

  const override = (key: string, change: Override) =>
    setOverrides((prev) => ({ ...prev, [key]: { ...prev[key], ...change } }))

  /** „Importuj”: w trybie „zastąp” najpierw potwierdzenie z liczbą danych do usunięcia. */
  async function onImportClick() {
    setError(null)
    if (mode === 'append') return runImport()
    try {
      setConfirm(await repository.countMonthsData(plan.months))
    } catch (err) {
      setError(`Nie udało się policzyć danych do usunięcia: ${String(err)}`)
    }
  }

  async function runImport() {
    setBusy(true)
    setError(null)
    try {
      if (mode === 'replace') {
        // Kopia zapasowa całej bazy przed usunięciem czegokolwiek; błąd przerywa import.
        await downloadBackup()
      }
      const result = await applyImport(plan, repository, mode, archiveSelection)
      const categories = await repository.listCategories()
      const entries = (await Promise.all(result.years.map((y) => repository.listEntries(y)))).flat()
      const budgets = (await Promise.all(result.years.map((y) => repository.listMonthBudgets(y)))).flat()
      setDone({
        result,
        report: compareWithSheet(plan.references, categories, entries, budgets),
        skippedNotes: plan.skippedNotes,
      })
    } catch (err) {
      setError(`Import nie powiódł się: ${String(err)}`)
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }

  /** W trybie „zastąp” istniejące kategorie zostają bez zmian – ich ustawień nie edytujemy w podglądzie. */
  const locked = (c: CategoryDraft) => mode === 'replace' && existing.has(c.key)
  /** Ustawienia do pokazania: zablokowana (istniejąca) kategoria pokazuje swoje rzeczywiste ustawienia, nie zgadnięte. */
  const shown = (c: CategoryDraft) => {
    const e = locked(c) ? existing.get(c.key) : undefined
    return {
      groupId: e?.kind === 'expense' ? e.groupId : draftGroupId(c, groups, existing.get(c.key)),
      accounting: e?.kind === 'expense' ? e.accounting : (c.accounting ?? 'regular'),
      includeInBalance: e?.kind === 'income' ? e.includeInBalance : (c.includeInBalance ?? true),
    }
  }

  const expenses = plan.categories.filter((c) => c.kind === 'expense')
  const incomes = plan.categories.filter((c) => c.kind === 'income')
  const trackers = plan.categories.filter((c) => c.kind === 'tracker')

  return (
    <section className="import">
      <h2>Import z arkusza (format własny)</h2>
      <p className="hint">Plik jest czytany wyłącznie w przeglądarce i nigdzie nie jest wysyłany.</p>
      <input type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} />
      {error && <p role="alert" className="error">{error}</p>}

      {sheets.length > 0 && !done && (
        <>
          <h3>Arkusze w pliku {fileName}</h3>
          <ul className="plain">
            {sheets.map((s) => {
              const sorted = [...s.months].sort((a, b) => a.year - b.year || a.month - b.month)
              const first = sorted[0]
              const last = sorted.at(-1)
              return (
                <li key={s.name}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.has(s.name)}
                      disabled={s.months.length === 0}
                      onChange={() => toggleSheet(s.name)}
                    />{' '}
                    <strong>{s.name}</strong>{' '}
                    {first && last
                      ? `– ${monthLabel(first.year, first.month)} … ${monthLabel(last.year, last.month)}, ${s.rows.length} pozycji`
                      : '– brak miesięcy'}
                  </label>
                  {s.warnings.length > 0 && (
                    <details>
                      <summary>Ostrzeżenia ({s.warnings.length})</summary>
                      <ul>
                        {s.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              )
            })}
          </ul>

          {conflicts.length > 0 && (
            <>
              <h3>Te same miesiące w kilku arkuszach</h3>
              {conflicts.map((c) => (
                <div key={c.id} className="warning">
                  <p>
                    Arkusze {c.sheets.map((n) => `„${n}”`).join(', ')} zawierają te same miesiące:{' '}
                    {c.months.map((m) => monthLabel(m.year, m.month)).join(', ')}.
                  </p>
                  <label>
                    Wygrywa:{' '}
                    <select
                      value={winners[c.id] ?? c.sheets[0]}
                      onChange={(e) => setWinners((prev) => ({ ...prev, [c.id]: e.target.value }))}
                    >
                      {c.sheets.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ))}
            </>
          )}

          <h3>Wydatki ({expenses.length})</h3>
          <div className="table-scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th>Pozycja</th>
                  <th>Grupa</th>
                  <th>Rozliczenie</th>
                  <th>Kwota domyślna</th>
                  <th>Lata</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((c) => (
                  <tr key={c.key}>
                    <th scope="row">
                      {c.name}
                      {existing.has(c.key) && <small className="hint"> (istnieje)</small>}
                    </th>
                    <td>
                      <select
                        aria-label={`Grupa: ${c.name}`}
                        value={shown(c).groupId ?? ''}
                        disabled={locked(c)}
                        title={locked(c) ? 'Kategoria już istnieje – jej ustawienia zostaną bez zmian' : undefined}
                        onChange={(e) => override(c.key, { groupId: e.target.value })}
                      >
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        aria-label={`Rozliczenie: ${c.name}`}
                        value={shown(c).accounting}
                        disabled={locked(c)}
                        title={locked(c) ? 'Kategoria już istnieje – jej ustawienia zostaną bez zmian' : undefined}
                        onChange={(e) => override(c.key, { accounting: e.target.value as Accounting })}
                      >
                        {ACCOUNTING_ORDER.map((a) => (
                          <option key={a} value={a}>
                            {ACCOUNTING_LABELS[a].toLocaleLowerCase('pl')}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="num">{formatPLN(c.defaultAmount)}</td>
                    <td>{c.years.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3>Przychody ({incomes.length})</h3>
          <div className="table-scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th>Pozycja</th>
                  <th>Wlicza się do bilansu</th>
                  <th>Kwota domyślna</th>
                  <th>Lata</th>
                </tr>
              </thead>
              <tbody>
                {incomes.map((c) => (
                  <tr key={c.key}>
                    <th scope="row">
                      {c.name}
                      {existing.has(c.key) && <small className="hint"> (istnieje)</small>}
                    </th>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${c.name} wlicza się do bilansu`}
                        checked={shown(c).includeInBalance}
                        disabled={locked(c)}
                        onChange={(e) => override(c.key, { includeInBalance: e.target.checked })}
                      />
                    </td>
                    <td className="num">{formatPLN(c.defaultAmount)}</td>
                    <td>{c.years.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3>Wiersze informacyjne ({trackers.length})</h3>
          <p>{trackers.map((c) => c.name).join(', ') || '–'}</p>

          {plan.warnings.length > 0 && (
            <ul className="warning">
              {plan.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}

          <p>
            Do zapisania: {plan.categories.length} kategorii, {plan.entries.length} wpisów, {plan.budgets.length} budżetów
            miesięcznych.
            {plan.entries.some((e) => e.includeInBalance === false) &&
              ` Przychody wyłączone z bilansu według formuły „Zostaje”: ${plan.entries.filter((e) => e.includeInBalance === false).length} wpisów.`}
            {plan.skippedNotes.length > 0 && ` Notatki przy pustej kwocie (pokazane po imporcie): ${plan.skippedNotes.length}.`}
          </p>

          {(archive.toArchive.length > 0 || archive.toRestore.length > 0) && (
            <fieldset className="archive-plan">
              <legend>Archiwizacja kategorii</legend>
              <p className="hint">
                Aktualne są kategorie z arkusza najnowszego importowanego roku ({plan.latestYear}) – także wiersze bez
                kwot. Pozostałe znikną z list (Miesiąc, Rok bieżący, Dodaj pozycję, Nowy rok), ale ich historia zostaje.
                Kategorie z wpisami po {plan.latestYear} nie są archiwizowane.
              </p>
              <label className="check">
                <input type="checkbox" checked={archiveUnused} onChange={(e) => setArchiveUnused(e.target.checked)} />
                Archiwizuj nieużywane
              </label>
              {archiveUnused && (
                <div className="archive-lists">
                  <ArchiveList title="Do zarchiwizowania" items={archive.toArchive} skip={archiveSkip} onToggle={toggleSkip} />
                  <ArchiveList title="Do przywrócenia" items={archive.toRestore} skip={archiveSkip} onToggle={toggleSkip} />
                </div>
              )}
            </fieldset>
          )}

          <fieldset className="choice import-mode">
            <legend>Tryb importu</legend>
            <label>
              <input type="radio" name="import-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} />
              <span>
                <strong>Zastąp dane z importowanych miesięcy</strong> (zalecane) – usuwa wszystkie wpisy i budżety z{' '}
                {plan.months.length} miesięcy obecnych w wybranych arkuszach, potem importuje. Istniejące kategorie
                zostają bez zmian.
              </span>
            </label>
            <label>
              <input type="radio" name="import-mode" checked={mode === 'append'} onChange={() => setMode('append')} />
              <span>
                <strong>Dodaj do istniejących</strong> – nadpisuje tylko te same pozycje w tych samych miesiącach; pozostałe
                wpisy zostają, a dopasowane kategorie dostają ustawienia z podglądu.
              </span>
            </label>
          </fieldset>
          {mode === 'append' && (
            <p className="warning">
              Ręcznie dodane wpisy w importowanych miesiącach zostaną i wejdą do podsumowań, więc porównanie z arkuszem
              może pokazać różnice, których w arkuszu nie ma.
            </p>
          )}

          {confirm ? (
            <div className="warning confirm" role="alertdialog" aria-label="Potwierdź zastąpienie danych">
              <p>
                Zostanie usuniętych <strong>{confirm.entries}</strong> wpisów i <strong>{confirm.budgets}</strong> budżetów
                miesięcznych z <strong>{plan.months.length}</strong> miesięcy, a w ich miejsce trafią dane z pliku. Przed
                usunięciem pobierze się kopia zapasowa całej bazy (plik JSON).
              </p>
              <div className="actions">
                <button type="button" onClick={() => setConfirm(null)} disabled={busy}>
                  Anuluj
                </button>
                <button type="button" className="primary" onClick={() => void runImport()} disabled={busy}>
                  {busy ? 'Importowanie…' : 'Pobierz kopię i zastąp'}
                </button>
              </div>
            </div>
          ) : (
            <button className="primary" disabled={busy || chosen.length === 0} onClick={() => void onImportClick()}>
              {busy ? 'Importowanie…' : 'Importuj'}
            </button>
          )}
        </>
      )}

      {done && <ImportReport done={done} />}
    </section>
  )
}

function ImportReport({ done: { result, report, skippedNotes } }: { done: Done }) {
  return (
    <>
      <h3>Zaimportowano</h3>
      <p>
        {result.mode === 'replace'
          ? `Tryb: zastąpiono dane z importowanych miesięcy (usunięto ${result.deleted?.entries ?? 0} wpisów i ${result.deleted?.budgets ?? 0} budżetów; kopia zapasowa pobrana). `
          : 'Tryb: dodano do istniejących. '}
        Kategorie: {result.categoriesCreated} nowych,{' '}
        {result.mode === 'replace'
          ? `${result.categoriesKept} istniejących bez zmian`
          : `${result.categoriesUpdated} zaktualizowanych`}
        {result.archived + result.restored > 0 &&
          `; zarchiwizowano ${result.archived}, przywrócono ${result.restored}`}
        . Wpisy: {result.entries}. Budżety miesięczne: {result.budgets}. Lata: {result.years.join(', ')}.
      </p>
      <h3>Porównanie z podsumowaniami arkusza</h3>
      <p>
        Porównano {report.compared} wartości, różnic: {report.differences.length}.
        {report.differences.length > 0 && ' Różnice mogą wynikać z ręcznie zmienionych formuł w arkuszu.'}
      </p>
      {report.differences.length > 0 && (
        <div className="table-scroll">
          <table className="grid">
            <thead>
              <tr>
                <th>Miesiąc</th>
                <th>Arkusz</th>
                <th>Wartość</th>
                <th>W arkuszu</th>
                <th>U nas</th>
                <th>Różnica</th>
              </tr>
            </thead>
            <tbody>
              {report.differences.map((d) => (
                <tr key={`${d.sheetName}|${d.year}|${d.month}|${d.field}`}>
                  <th scope="row">{monthLabel(d.year, d.month)}</th>
                  <td>{d.sheetName}</td>
                  <td>{FIELD_LABELS[d.field]}</td>
                  <td className="num">{formatPLN(d.sheet)}</td>
                  <td className="num">{formatPLN(d.ours)}</td>
                  <td className="num">{formatPLN(d.diff)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3>Pominięte notatki ({skippedNotes.length})</h3>
      {skippedNotes.length === 0 ? (
        <p>Brak – każda notatka trafiła do jakiegoś wpisu.</p>
      ) : (
        <>
          <p>
            Te statusy/notatki stały przy pustej kwocie, więc nie powstał dla nich wpis. Jeśli są ważne, dodaj je ręcznie
            na ekranie „Miesiąc”.
          </p>
          <div className="table-scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th>Arkusz</th>
                  <th>Pozycja</th>
                  <th>Miesiąc</th>
                  <th>Komórka</th>
                  <th>Tekst</th>
                </tr>
              </thead>
              <tbody>
                {skippedNotes.map((n) => (
                  <tr key={`${n.sheetName}|${n.address}`}>
                    <td>{n.sheetName}</td>
                    <th scope="row">{n.rowName}</th>
                    <td>{monthLabel(n.year, n.month)}</td>
                    <td>{n.address}</td>
                    <td>{n.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}

const KIND_LABELS: Record<ArchiveCandidate['kind'], string> = { expense: 'wydatek', income: 'przychód', tracker: 'saldo' }

function ArchiveList({
  title,
  items,
  skip,
  onToggle,
}: {
  title: string
  items: ArchiveCandidate[]
  skip: ReadonlySet<string>
  onToggle: (key: string) => void
}) {
  if (items.length === 0) return null
  return (
    <div>
      <h4>
        {title} ({items.filter((c) => !skip.has(c.key)).length} z {items.length})
      </h4>
      <ul className="archive-list">
        {items.map((c) => (
          <li key={c.key}>
            <label className="check">
              <input type="checkbox" checked={!skip.has(c.key)} onChange={() => onToggle(c.key)} />
              {c.name} <small className="hint">· {KIND_LABELS[c.kind]}{c.categoryId === null ? ' · nowa z importu' : ''}</small>
            </label>
          </li>
        ))}
      </ul>
    </div>
  )
}
