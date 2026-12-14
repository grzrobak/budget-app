import { useEffect, useRef, type ReactNode } from 'react'

/** Panel modalny (na telefonie wysuwany od dołu) oparty na <dialog>. Esc i tło zamykają. */
export default function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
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
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  )
}
