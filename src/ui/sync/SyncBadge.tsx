import { useSync } from '../../sync/useSync'
import type { SyncPhase } from '../../sync/types'

function badgeText(phase: SyncPhase, lastSyncedAt: number | null): string {
  const time = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
    : null
  switch (phase) {
    case 'syncing':
      return 'Synchronizacja…'
    case 'synced':
      return time ? `Zsynchronizowano ${time}` : 'Zsynchronizowano'
    case 'pending':
      return 'Czekają zmiany'
    case 'offline':
      return 'Offline'
    case 'needs-auth':
      return 'Zaloguj ponownie'
    case 'error':
      return 'Błąd synchronizacji'
    default:
      return 'Synchronizacja'
  }
}

/** Wskaźnik stanu synchronizacji w nagłówku (pojawia się, gdy synchronizacja jest włączona). */
export default function SyncBadge() {
  const { status, enabled } = useSync()
  if (!enabled) return null
  return (
    <span className={`sync-badge sync-${status.phase}`} title={status.error ?? undefined} aria-live="polite">
      <span aria-hidden="true">☁</span> {badgeText(status.phase, status.lastSyncedAt)}
    </span>
  )
}
