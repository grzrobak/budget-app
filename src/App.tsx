import { useState } from 'react'
import MonthScreen from './ui/month/MonthScreen'
import SettingsScreen from './ui/settings/SettingsScreen'
import YearScreen from './ui/year/YearScreen'

type Screen = 'month' | 'year' | 'settings'

const SCREENS: [Screen, string][] = [
  ['month', 'Miesiąc'],
  ['year', 'Rok'],
  ['settings', 'Ustawienia'],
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
      {screen === 'year' && <YearScreen />}
      {screen === 'settings' && <SettingsScreen />}
    </main>
  )
}
