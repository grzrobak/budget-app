import { lazy, Suspense, useState } from 'react'
import MonthScreen from './ui/month/MonthScreen'
import YearPreview from './ui/YearPreview'

// SheetJS jest duży – ładujemy go dopiero po wejściu na ekran importu.
const ImportScreen = lazy(() => import('./ui/ImportScreen'))

type Screen = 'month' | 'year' | 'import'

const SCREENS: [Screen, string][] = [
  ['month', 'Miesiąc'],
  ['year', 'Rok'],
  ['import', 'Import'],
]

export default function App() {
  const [screen, setScreen] = useState<Screen>('month')

  return (
    <main className="app">
      <header className="app-header">
        <h1>Budżet</h1>
        <nav className="tabs">
          {SCREENS.map(([id, label]) => (
            <button key={id} aria-pressed={screen === id} onClick={() => setScreen(id)}>
              {label}
            </button>
          ))}
        </nav>
      </header>
      {screen === 'month' && <MonthScreen />}
      {screen === 'year' && <YearPreview />}
      {screen === 'import' && (
        <Suspense fallback={<p>Wczytywanie…</p>}>
          <ImportScreen />
        </Suspense>
      )}
    </main>
  )
}
