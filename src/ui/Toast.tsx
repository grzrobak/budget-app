import { useEffect } from 'react'

export interface ToastData {
  /** Zmienia się przy każdym nowym powiadomieniu – restartuje odliczanie. */
  id: number
  message: string
  onUndo?: () => void
  /** Dodatkowy wybór obok „Cofnij”, np. „Zmień też kolejne”. */
  action?: { label: string; onClick: () => void }
}

const TIMEOUT_MS = 6000
/** Z wyborem do podjęcia dajemy więcej czasu. */
const ACTION_TIMEOUT_MS = 12000

/** Powiadomienie na dole ekranu z opcjonalnym „Cofnij”; znika samo po kilku sekundach. */
export default function Toast({ toast, onDismiss }: { toast: ToastData; onDismiss: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, toast.action ? ACTION_TIMEOUT_MS : TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [toast.id, toast.action, onDismiss])

  return (
    <div className="toast" role="status" aria-live="polite">
      <span>{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            onDismiss()
            toast.action?.onClick()
          }}
        >
          {toast.action.label}
        </button>
      )}
      {toast.onUndo && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            // Najpierw zamknij – „Cofnij” może pokazać nowe powiadomienie.
            onDismiss()
            toast.onUndo?.()
          }}
        >
          Cofnij
        </button>
      )}
    </div>
  )
}
