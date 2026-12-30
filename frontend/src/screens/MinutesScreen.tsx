import { useState } from 'react'
import { longDate, longDateTime, type MeetingSummary, type Member } from '../lib/minutes'
import { MinutesEditor } from './MinutesEditor'

type Open = { id: string | null } | null

export function MinutesScreen({
  meetings,
  members,
  onChanged,
}: {
  meetings: MeetingSummary[]
  members: Member[]
  onChanged: () => void
}) {
  const [open, setOpen] = useState<Open>(null)

  if (open) {
    return (
      <MinutesEditor
        key={open.id ?? 'new'}
        meetingId={open.id}
        members={members}
        onClose={() => {
          setOpen(null)
          onChanged()
        }}
      />
    )
  }

  return (
    <section className="screen">
      <h1>Meeting minutes</h1>
      <p className="hint">Fill in the form after each meeting, sign it, then email the PDF to the members.</p>
      <button type="button" className="primary" onClick={() => setOpen({ id: null })}>Start new minutes</button>

      {meetings.length === 0 && <p className="hint">No minutes yet.</p>}
      <ul className="list">
        {meetings.map((m) => (
          <li key={m.id}>
            <button type="button" className="entry" onClick={() => setOpen({ id: m.id })}>
              <span className="entry-when">{m.year} Annual Meeting</span>
              <span className="entry-notes">{longDate(m.meeting_date)} at {m.location}</span>
              <span className="entry-values">
                <span className={m.signed ? 'pill ok' : 'pill low'}>
                  {m.signed ? 'Signed by both' : `Signed by ${m.signed_count} of 2`}
                </span>
                <span className="pill">{m.quorum} lots present</span>
                {m.last_emailed && <span className="pill">Emailed {longDateTime(m.last_emailed)}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
