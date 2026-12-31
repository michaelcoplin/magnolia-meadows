import type { ReactNode } from 'react'

// A section that is closed until the person taps its heading.
export function Fold({
  id,
  title,
  open,
  onToggle,
  children,
}: {
  id: string
  title: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <section className="fold">
      <h2>
        <button type="button" className="fold-head" aria-expanded={open} aria-controls={`fold-${id}`} onClick={onToggle}>
          <span>{title}</span>
          <span className="chev" aria-hidden="true">›</span>
        </button>
      </h2>
      {open && <div className="fold-body" id={`fold-${id}`}>{children}</div>}
    </section>
  )
}
