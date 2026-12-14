import { useSync } from '../../sync/useSync'
import type { SyncPhase, SyncSummary } from '../../sync/types'

const PHASE_TEXT: Record<SyncPhase, string> = {
  idle: 'wyłączona',
  syncing: 'synchronizacja…',
  synced: 'zsynchronizowano',
  pending: 'czekają zmiany',
  offline: 'offline',
  'needs-auth': 'zaloguj ponownie',
  error: 'błąd',
}

function Summary({ summary }: { summary: SyncSummary }) {
  return (
    <div className="sync-summary">
      <h4>Ostatnie scalanie</h4>
      <p>
        {summary.downloaded
          ? 'Pobrano całość z Dysku (urządzenie bez danych użytkownika). '
          : 'Scalono dane z Dyskiem. '}
        Nowe z Dysku: {summary.remoteOnly}, nowe lokalne: {summary.localOnly}, konflikty: {summary.conflicts} (lokalne
        wygrały {summary.localWins}, zdalne {summary.remoteWins}).
        {summary.purged > 0 && ` Usunięto ${summary.purged} starych nagrobków.`}
      </p>
      <p>
        Rekordów w pliku: {summary.uploaded}. Czas: {new Date(summary.at).toLocaleString('pl-PL')}.
      </p>
    </div>
  )
}

/** Sekcja „Synchronizacja” w Ustawieniach: stan, połączenie, ręczna synchronizacja i podsumowanie scalenia. */
export default function SyncSection() {
  const { status, enabled, configured, connect, disconnect, syncNow } = useSync()
  return (
    <section className="sync-section">
      <h3>Synchronizacja</h3>
      <p className="hint">
        Dane trzymasz na tym urządzeniu. Po zalogowaniu do Google zapisujemy je w ukrytym folderze własnym aplikacji na
        Twoim Dysku (appDataFolder) – tylko Ty masz do nich dostęp. To samo konto na telefonie i komputerze daje te same
        dane.
      </p>
      {!configured && (
        <p className="warning">
          Brak konfiguracji Google – ustaw <code>VITE_GOOGLE_CLIENT_ID</code> (opis w README).
        </p>
      )}
      <p>
        Stan: <strong>{PHASE_TEXT[status.phase]}</strong>
        {status.lastSyncedAt !== null && <> · ostatnio zsynchronizowano {new Date(status.lastSyncedAt).toLocaleString('pl-PL')}</>}
      </p>
      {status.error && <p className="error">{status.error}</p>}
      <div className="actions">
        {enabled ? (
          <>
            <button type="button" className="primary" disabled={!configured || status.phase === 'syncing'} onClick={syncNow}>
              {status.phase === 'syncing' ? 'Synchronizowanie…' : 'Synchronizuj'}
            </button>
            <button type="button" onClick={disconnect}>
              Rozłącz
            </button>
          </>
        ) : (
          <button type="button" className="primary" disabled={!configured} onClick={connect}>
            Połącz z Google Drive
          </button>
        )}
      </div>
      {status.lastSummary && <Summary summary={status.lastSummary} />}
    </section>
  )
}
