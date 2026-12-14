import { useEffect, useRef, type ReactNode } from 'react'

interface Props {
  title: string
  onClose: () => void
  /** Akcje w nagłówku panelu – na telefonie zawsze u góry, nad klawiaturą. */
  actions?: ReactNode
  children: ReactNode
}

/** Panel modalny (na telefonie wysuwany od dołu) oparty na <dialog>. Esc i tło zamykają. */
export default function Sheet({ title, onClose, actions, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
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
        <header className="sheet-header">
          <h2>{title}</h2>
          {actions && <div className="sheet-actions">{actions}</div>}
        </header>
        {children}
      </div>
    </dialog>
  )
}
