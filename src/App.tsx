import { lazy, Suspense, useState } from 'react'
import BalancesScreen from './ui/balances/BalancesScreen'
import CategoriesScreen from './ui/categories/CategoriesScreen'
import MonthScreen from './ui/month/MonthScreen'
import MoreScreen, { type MoreScreenId } from './ui/more/MoreScreen'
import SettingsScreen from './ui/settings/SettingsScreen'
import SyncBadge from './ui/sync/SyncBadge'
import NewYearPanel from './ui/year/NewYearPanel'
import YearScreen from './ui/year/YearScreen'
import BackupSection from './ui/settings/BackupSection'
import type { YearMonth } from './domain/types'

const LegacySheetImport = lazy(() => import('./import/legacy-sheet'))

type Tab = 'month' | 'year' | 'balances' | 'more'

const TABS: [Tab, string, string][] = [
  ['month', 'Miesiąc', '▤'],
  ['year', 'Rok', '▦'],
  ['balances', 'Cele', '◎'],
]

export default function App() {
  const [tab, setTab] = useState<Tab>('month')
  /** Pod-ekran otwarty z listy narzędzi; `null` = lista. */
  const [moreScreen, setMoreScreen] = useState<MoreScreenId | null>(null)

  /** Miesiąc wybrany na ekranie Rok; `undefined` = bieżący. */
  const [startMonth, setStartMonth] = useState<YearMonth | undefined>()

  const openTab = (next: Tab) => {
    setStartMonth(undefined)
    setTab(next)
    setMoreScreen(null)
  }

  return (
    <>
      <main className="app">
        <header className="app-header">
          <h1>Budżet</h1>
          <SyncBadge />
          <button
            type="button"
            className="tools-button"
            aria-label="Narzędzia i ustawienia"
            aria-current={tab === 'more' ? 'page' : undefined}
            onClick={() => openTab('more')}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 7h9M19 7h1M4 17h1M11 17h9" strokeLinecap="round" />
              <circle cx="16" cy="7" r="2.5" />
              <circle cx="8" cy="17" r="2.5" />
            </svg>
          </button>
        </header>
        {tab === 'month' && <MonthScreen start={startMonth} />}
        {tab === 'year' && (
          <YearScreen
            onOpenMonth={(ym) => {
              setStartMonth(ym)
              setTab('month')
            }}
          />
        )}
        {tab === 'balances' && <BalancesScreen />}
        {tab === 'more' &&
          (moreScreen === null ? (
            <MoreScreen onOpen={setMoreScreen} />
          ) : (
            <MoreSubScreen id={moreScreen} onBack={() => setMoreScreen(null)} />
          ))}
      </main>
      <nav className="bottom-nav" aria-label="Ekrany">
        {TABS.map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => openTab(id)}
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

/** Ekrany otwierane z listy narzędzi – z powrotem do listy. */
function MoreSubScreen({ id, onBack }: { id: MoreScreenId; onBack: () => void }) {
  const back = (
    <button type="button" className="back" onClick={onBack}>
      ← Narzędzia
    </button>
  )
  switch (id) {
    case 'plan':
      return <PlanYearScreen onBack={onBack} />
    case 'categories':
      return (
        <section>
          {back}
          <CategoriesScreen />
        </section>
      )
    case 'import':
      return (
        <section>
          {back}
          <Suspense fallback={<p>Wczytywanie…</p>}>
            <LegacySheetImport />
          </Suspense>
        </section>
      )
    case 'backup':
      return (
        <section className="settings">
          {back}
          <h2>Kopia zapasowa</h2>
          <BackupSection />
        </section>
      )
    case 'settings':
      return (
        <>
          {back}
          <SettingsScreen />
        </>
      )
  }
}

/** Kreator planu roku uruchomiony z listy narzędzi (bez przechodzenia na ekran Rok). */
function PlanYearScreen({ onBack }: { onBack: () => void }) {
  const [created, setCreated] = useState<number | null>(null)
  const currentYear = new Date().getFullYear()
  if (created !== null) {
    return (
      <section>
        <button type="button" className="back" onClick={onBack}>
          ← Narzędzia
        </button>
        <p>Utworzono plan na {created}. Znajdziesz go na ekranie „Rok".</p>
      </section>
    )
  }
  return <NewYearPanel sourceYear={currentYear} onCancel={onBack} onDone={setCreated} />
}
