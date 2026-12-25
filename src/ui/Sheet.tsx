import { useEffect, useRef, type ReactNode } from 'react'

interface Props {
  title: string
  onClose: () => void
  /** Własny nagłówek zamiast tytułu i akcji (np. Anuluj / tytuł / Zapisz). */
  header?: ReactNode
  /** Akcje obok tytułu, gdy nie ma własnego nagłówka. */
  actions?: ReactNode
  children: ReactNode
}

/** Panel modalny (na telefonie wysuwany od dołu) oparty na <dialog>. Esc i tło zamykają. */
export default function Sheet({ title, onClose, header, actions, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog || dialog.open) return
    dialog.showModal()
    // showModal ustawia fokus na pierwszym przycisku; formularz może wskazać swoje pole.
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [])

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      <div className="sheet-body">
        {header ?? (
          <header className="sheet-header">
            <h2>{title}</h2>
            {actions && <div className="sheet-actions">{actions}</div>}
          </header>
        )}
        {children}
      </div>
    </dialog>
  )
}
