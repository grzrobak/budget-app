import { useEffect } from 'react'

export interface ToastData {
  /** Zmienia się przy każdym nowym powiadomieniu – restartuje odliczanie. */
  id: number
  message: string
  onUndo?: () => void
}

const TIMEOUT_MS = 6000

/** Powiadomienie na dole ekranu z opcjonalnym „Cofnij”; znika samo po kilku sekundach. */
export default function Toast({ toast, onDismiss }: { toast: ToastData; onDismiss: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [toast.id, onDismiss])

  return (
    <div className="toast" role="status" aria-live="polite">
      <span>{toast.message}</span>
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
