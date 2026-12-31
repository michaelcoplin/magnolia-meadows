import { useEffect, useRef } from 'react'

export type PdfState = {
  title: string
  phase: 'working' | 'ready' | 'error'
  // What is being opened: the PDF being made, or a posted file ("document", "image").
  kind?: string
  url?: string
  error?: string
}

// A PDF is made (or fetched) on the server, which takes a few seconds. This tells the person
// what is happening, then offers the finished PDF as a link they tap themselves. A link tapped
// by the person is never blocked as a pop-up, unlike a tab opened after waiting.
export function PdfDialog({ state, onClose }: { state: PdfState; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const working = state.phase === 'working'
  const kind = state.kind ?? 'PDF'

  useEffect(() => {
    if (working) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [working, onClose])

  useEffect(() => {
    if (!working) closeRef.current?.focus()
  }, [working])

  return (
    <div className="backdrop" onClick={working ? undefined : onClose}>
      <div role="dialog" aria-modal="true" aria-label={state.title} aria-busy={working} className="dialog" onClick={(e) => e.stopPropagation()}>
        <h2>{state.title}</h2>
        {working && (
          <p className="busy-line" role="status">
            <span className="spinner" aria-hidden="true" />
            {kind === 'PDF' ? 'Generating the PDF.' : 'Getting the file.'} This takes a few seconds, please wait.
          </p>
        )}
        {state.phase === 'ready' && (
          <p role="status">Your {kind} is ready.</p>
        )}
        {state.phase === 'error' && <p role="alert" className="error">{state.error}</p>}
        <div className="row">
          {!working && <button ref={closeRef} onClick={onClose}>Close</button>}
          {state.phase === 'ready' && state.url && (
            <a className="button primary" href={state.url} target="_blank" rel="noopener noreferrer" onClick={onClose}>
              Open the {kind}
            </a>
          )}
        </div>
      </div>
    </div>
  )
}
