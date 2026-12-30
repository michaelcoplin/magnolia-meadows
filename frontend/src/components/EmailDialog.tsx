import { useEffect, useRef, useState } from 'react'
import type { Member } from '../lib/minutes'

// Choose who gets the minutes (everyone is ticked to start) and add an optional note.
export function EmailDialog({
  members,
  signed,
  busy,
  onSend,
  onCancel,
}: {
  members: Member[]
  signed: boolean
  busy: boolean
  onSend: (recipients: string[], note: string) => void
  onCancel: () => void
}) {
  const [chosen, setChosen] = useState<string[]>(() => members.map((m) => m.email))
  const [note, setNote] = useState('')
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const toggle = (email: string) =>
    setChosen((c) => (c.includes(email) ? c.filter((e) => e !== email) : [...c, email]))

  return (
    <div className="backdrop" onClick={onCancel}>
      <div role="dialog" aria-modal="true" aria-label="Email the minutes" className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <h2>Email the minutes</h2>
        <p>The PDF is attached to the email.</p>
        {!signed && <p className="warn">Not everyone has signed yet, so the email subject will start with DRAFT.</p>}
        <div className="check-list">
          {members.map((m) => (
            <label key={m.email} className="check">
              <input type="checkbox" checked={chosen.includes(m.email)} onChange={() => toggle(m.email)} />
              <span>
                {m.name || m.email}
                <span className="sub">{m.email}</span>
              </span>
            </label>
          ))}
        </div>
        <label>
          Note (optional)
          <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row">
          <button ref={cancelRef} onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="primary" disabled={busy || chosen.length === 0} onClick={() => onSend(chosen, note)}>
            {busy ? 'Sending…' : `Send to ${chosen.length}`}
          </button>
        </div>
      </div>
    </div>
  )
}
