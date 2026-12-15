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

const LegacySheetImport = lazy(() => import('./import/legacy-sheet'))

type Tab = 'month' | 'year' | 'balances' | 'more'

const TABS: [Tab, string, string][] = [
  ['month', 'Miesiąc', '▤'],
  ['year', 'Rok', '▦'],
  ['balances', 'Salda', '⚖'],
  ['more', 'Więcej', '⋯'],
]

export default function App() {
  const [tab, setTab] = useState<Tab>('month')
  /** Pod-ekran otwarty z „Więcej"; `null` = lista. */
  const [moreScreen, setMoreScreen] = useState<MoreScreenId | null>(null)

  const openTab = (next: Tab) => {
    setTab(next)
    setMoreScreen(null)
  }

  return (
    <>
      <main className="app">
        <header className="app-header">
          <h1>Budżet</h1>
          <SyncBadge />
        </header>
        {tab === 'month' && <MonthScreen />}
        {tab === 'year' && <YearScreen />}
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

/** Ekrany otwierane z „Więcej" – z powrotem do listy. */
function MoreSubScreen({ id, onBack }: { id: MoreScreenId; onBack: () => void }) {
  const back = (
    <button type="button" className="back" onClick={onBack}>
      ← Więcej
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

/** Kreator planu roku uruchomiony z „Więcej" (bez przechodzenia na ekran Rok). */
function PlanYearScreen({ onBack }: { onBack: () => void }) {
  const [created, setCreated] = useState<number | null>(null)
  const currentYear = new Date().getFullYear()
  if (created !== null) {
    return (
      <section>
        <button type="button" className="back" onClick={onBack}>
          ← Więcej
        </button>
        <p>Utworzono plan na {created}. Znajdziesz go na ekranie „Rok".</p>
      </section>
    )
  }
  return <NewYearPanel sourceYear={currentYear} onCancel={onBack} onDone={setCreated} />
}
