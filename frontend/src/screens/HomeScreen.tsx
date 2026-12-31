import { useEffect, useRef, useState } from 'react'
import { longDate, longDateTime, type MeetingSummary, type Member } from '../lib/minutes'

export type Destination = 'minutes' | 'documents' | 'members' | 'account'

const TASKS: { to: Destination; title: string; text: string }[] = [
  { to: 'minutes', title: 'Meeting minutes', text: 'Fill in the minutes after a meeting, sign them, and email the PDF to the members.' },
  { to: 'documents', title: 'Documents', text: 'Open the covenants, plat, state registration, tax bill and past minutes.' },
  { to: 'members', title: 'Members', text: 'Add or remove a member, change a name or email, or reset a password.' },
  { to: 'account', title: 'Account', text: 'Change your own password or sign out.' },
]

export function HomeScreen({
  me,
  members,
  meetings,
  onGo,
}: {
  me: string
  members: Member[]
  meetings: MeetingSummary[]
  onGo: (to: Destination) => void
}) {
  const mine = members.find((m) => m.email.toLowerCase() === me.toLowerCase())
  const first = (mine?.name || '').split(' ')[0]
  const latest = meetings[0]
  const [help, setHelp] = useState(false)

  return (
    <section className="screen">
      <h1>{first ? `Welcome, ${first}` : 'Welcome'}</h1>
      <p className="hint">
        This is the private site for the Magnolia Meadows Home Owners Association. Use the buttons at the top (or the bottom
        of the screen on a phone) to move around. Select <strong>Magnolia Meadows HOA</strong> at the top at any time to
        come back to this page.
      </p>

      <div className="tasks">
        {TASKS.map((t) => (
          <button key={t.to} type="button" className="task" onClick={() => onGo(t.to)}>
            <strong>{t.title}</strong>
            <span>{t.text}</span>
          </button>
        ))}
      </div>

      <div className="info-card">
        <h2>Latest minutes</h2>
        {latest ? (
          <>
            <p className="home-line">
              <strong>{latest.year} Annual Meeting</strong>, {longDate(latest.meeting_date)}
            </p>
            <p className="home-line">
              {latest.signed ? 'Signed by both officers.' : `Signed by ${latest.signed_count} of 2 officers.`}{' '}
              {latest.last_emailed ? `Last emailed ${longDateTime(latest.last_emailed)}.` : 'Not emailed yet.'}
            </p>
          </>
        ) : (
          <p className="hint">No minutes have been started yet.</p>
        )}
        <button type="button" onClick={() => onGo('minutes')}>Go to meeting minutes</button>
      </div>

      <div className="info-card">
        <h2>Help</h2>
        <p className="hint">Step by step instructions for the meeting minutes, and a few things worth knowing.</p>
        <button type="button" onClick={() => setHelp(true)}>Open help</button>
      </div>
      {help && <HelpDialog onClose={() => setHelp(false)} />}
    </section>
  )
}

// The how-to and the tips, in a window the member opens when they want them.
function HelpDialog({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="backdrop" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Help" className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <h2>Help</h2>
        <h3>How to do the meeting minutes</h3>
        <ol className="howto">
            <li>Open <strong>Meeting minutes</strong> and select <strong>Start new minutes</strong>. It starts from last meeting's details, so you mostly change what is different.</li>
            <li>Set the date and time, then list who attended for each property. Leave "Members present" empty for a property that did not attend.</li>
            <li>Each part of the minutes is a section that opens when you select its heading (or use <strong>Expand all</strong>). Check the assessment amounts, the board, and the wording for landscaping, insurance and covenants. Add anything else under <strong>Other business</strong>.</li>
            <li>Select <strong>Save</strong>. Use <strong>Make PDF</strong> at any time to see how the minutes will look.</li>
            <li>When the minutes are final, the Secretary and the President each sign at the bottom, by typing their name or drawing with a finger or mouse. Then save again.</li>
            <li>Once both have signed and saved, a signed copy is filed automatically in <strong>Documents</strong> under Meeting Minutes.</li>
            <li>Select <strong>Email the minutes</strong> to send the PDF to the members you choose. If someone has not signed yet, the email is marked DRAFT.</li>
        </ol>
        <h3>Good to know</h3>
        <ul className="howto">
            <li>Changes are not kept until you select Save. The site asks before you leave with unsaved changes.</li>
            <li>Documents open through a link that expires after five minutes. PDFs and images open in a new tab and Word files download. Select the document again for a fresh link. Members can upload PDF, Word and image files, up to 4 MB, and can remove only the ones uploaded this way.</li>
            <li>The sections of the minutes come from a template. Under <strong>Template</strong> on the minutes page you can rename, add, remove or reorder sections, save the layout as a new template, and return to the built-in Default at any time.</li>
            <li>Everyone who can sign in can manage the other members, so only add people who should see the Association's records.</li>
            <li>A member's email address is how they sign in. After you change it, they sign in with the new one.</li>
            <li>If someone forgets their password, use <strong>Reset password</strong> on the Members page. They get a temporary password by email and choose a new one when they sign in.</li>
        </ul>
        <button ref={closeRef} type="button" onClick={onClose}>Close</button>
      </div>
    </div>
  )
}
