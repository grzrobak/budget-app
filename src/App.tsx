import { lazy, Suspense, useState } from 'react'
import YearPreview from './ui/YearPreview'

// SheetJS jest duży – ładujemy go dopiero po wejściu na ekran importu.
const ImportScreen = lazy(() => import('./ui/ImportScreen'))

type Screen = 'preview' | 'import'

export default function App() {
  const [screen, setScreen] = useState<Screen>('preview')

  return (
    <main className="app">
      <header className="app-header">
        <h1>Budżet</h1>
        <nav className="tabs">
          <button aria-pressed={screen === 'preview'} onClick={() => setScreen('preview')}>
            Podgląd
          </button>
          <button aria-pressed={screen === 'import'} onClick={() => setScreen('import')}>
            Import
          </button>
        </nav>
      </header>
      {screen === 'preview' && <YearPreview />}
      {screen === 'import' && (
        <Suspense fallback={<p>Wczytywanie…</p>}>
          <ImportScreen />
        </Suspense>
      )}
    </main>
  )
}
