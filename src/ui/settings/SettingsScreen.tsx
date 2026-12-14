import { lazy, Suspense, useState } from 'react'
import BackupSection from './BackupSection'
import SyncSection from './SyncSection'

// Narzędzie migracyjne ładowane tylko na żądanie – razem z SheetJS trafia do osobnego pakietu.
const LegacySheetImport = lazy(() => import('../../import/legacy-sheet'))

type Tool = 'legacy-sheet-import'

export default function SettingsScreen() {
  const [tool, setTool] = useState<Tool | null>(null)

  if (tool === 'legacy-sheet-import') {
    return (
      <section>
        <button type="button" className="back" onClick={() => setTool(null)}>
          ← Ustawienia
        </button>
        <Suspense fallback={<p>Wczytywanie…</p>}>
          <LegacySheetImport />
        </Suspense>
      </section>
    )
  }

  return (
    <section className="settings">
      <h2>Ustawienia</h2>
      <SyncSection />
      <BackupSection />
      <h3>Narzędzia</h3>
      <ul className="settings-list">
        <li>
          <button type="button" onClick={() => setTool('legacy-sheet-import')}>
            <strong>Import z arkusza (format własny)</strong>
            <span>Jednorazowe przeniesienie danych z dotychczasowego arkusza xlsx o konkretnym, własnym układzie.</span>
          </button>
        </li>
      </ul>
    </section>
  )
}
