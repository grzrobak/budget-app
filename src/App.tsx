import { useState } from 'react'
import CategoriesScreen from './ui/categories/CategoriesScreen'
import MonthScreen from './ui/month/MonthScreen'
import SettingsScreen from './ui/settings/SettingsScreen'
import SyncBadge from './ui/sync/SyncBadge'
import YearScreen from './ui/year/YearScreen'

type Screen = 'month' | 'year' | 'categories' | 'settings'

const SCREENS: [Screen, string, string][] = [
  ['month', 'Miesiąc', '▤'],
  ['year', 'Rok', '▦'],
  ['categories', 'Kategorie', '☰'],
  ['settings', 'Ustawienia', '⚙'],
]

export default function App() {
  const [screen, setScreen] = useState<Screen>('month')

  return (
    <>
      <main className="app">
        <header className="app-header">
          <h1>Budżet</h1>
          <SyncBadge />
        </header>
        {screen === 'month' && <MonthScreen />}
        {screen === 'year' && <YearScreen />}
        {screen === 'categories' && <CategoriesScreen />}
        {screen === 'settings' && <SettingsScreen />}
      </main>
      <nav className="bottom-nav" aria-label="Ekrany">
        {SCREENS.map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            aria-current={screen === id ? 'page' : undefined}
            onClick={() => setScreen(id)}
          >
            <span className="nav-icon" aria-hidden="true">
              {icon}
            </span>
            {label}
          </button>
        ))}
      </nav>
    </>
  )
}
