export type MoreScreenId = 'plan' | 'categories' | 'import' | 'backup' | 'settings'

const ITEMS: { id: MoreScreenId; title: string; description: string }[] = [
  { id: 'plan', title: 'Plan roku', description: 'Kreator planu na kolejny rok z regułami pozycji.' },
  { id: 'categories', title: 'Kategorie', description: 'Pozycje, grupy, kolejność i archiwizacja.' },
  { id: 'import', title: 'Import z arkusza', description: 'Jednorazowa migracja z dotychczasowego pliku xlsx.' },
  { id: 'backup', title: 'Kopia zapasowa', description: 'Eksport i przywracanie danych z pliku JSON.' },
  { id: 'settings', title: 'Ustawienia', description: 'Bezpieczny zapas i synchronizacja z Google Drive.' },
]

/** Hub „Więcej": pozostałe narzędzia aplikacji (nawigacja dolna ma cztery zakładki). */
export default function MoreScreen({ onOpen }: { onOpen: (id: MoreScreenId) => void }) {
  return (
    <section className="settings">
      <h2>Więcej</h2>
      <ul className="settings-list">
        {ITEMS.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => onOpen(item.id)}>
              <strong>{item.title}</strong>
              <span>{item.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
