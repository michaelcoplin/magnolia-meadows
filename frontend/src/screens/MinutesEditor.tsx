import { useEffect, useState } from 'react'
import { deleteMeeting, emailMinutes, getMeeting, newMeeting, previewPdf, saveMeeting } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EmailDialog } from '../components/EmailDialog'
import { IconBack } from '../components/Icons'
import { SignaturePad } from '../components/SignaturePad'
import { openLink } from '../lib/openLink'
import {
  longDateTime,
  quorumText,
  SIGNERS,
  signerName,
  type BoardRow,
  type Lot,
  type Meeting,
  type Member,
  type Signature,
  type SignerKey,
} from '../lib/minutes'

const todayLocal = () => new Date().toLocaleDateString('en-CA')

export function MinutesEditor({
  meetingId,
  members,
  onClose,
}: {
  meetingId: string | null
  members: Member[]
  onClose: () => void
}) {
  const [form, setForm] = useState<Meeting | null>(null)
  const [saved, setSaved] = useState('')
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<'leave' | 'delete' | 'email' | null>(null)

  useEffect(() => {
    let live = true
    const load = meetingId ? getMeeting(meetingId) : newMeeting()
    load
      .then((res) => {
        if (!live) return
        setForm(res.meeting)
        // A brand new meeting counts as unsaved until the first save.
        setSaved(meetingId ? JSON.stringify(res.meeting) : '')
      })
      .catch((err) => live && setLoadError(err instanceof Error ? err.message : 'Could not load the meeting.'))
    return () => {
      live = false
    }
  }, [meetingId])

  if (loadError) {
    return (
      <section className="screen">
        <button type="button" className="back" onClick={onClose}><IconBack /> Minutes</button>
        <p role="alert" className="error">{loadError}</p>
      </section>
    )
  }
  if (!form) return <p className="hint">Loading…</p>

  const dirty = JSON.stringify(form) !== saved
  const year = Number(form.meeting_date.slice(0, 4)) || ''
  const signed = SIGNERS.every((s) => form.signatures[s.key].kind !== '')

  const set = <K extends keyof Meeting>(key: K, value: Meeting[K]) => setForm({ ...form, [key]: value })
  const setLot = (i: number, patch: Partial<Lot>) => set('lots', form.lots.map((l, n) => (n === i ? { ...l, ...patch } : l)))
  const setBoard = (i: number, patch: Partial<BoardRow>) => set('board', form.board.map((b, n) => (n === i ? { ...b, ...patch } : b)))
  const setSignature = (key: SignerKey, sig: Signature) => set('signatures', { ...form.signatures, [key]: sig })

  async function save(): Promise<Meeting | null> {
    if (!form) return null
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const res = await saveMeeting(form)
      setForm(res.meeting)
      setSaved(JSON.stringify(res.meeting))
      return res.meeting
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Try again.')
      return null
    } finally {
      setBusy(false)
    }
  }

  async function onSave() {
    if (await save()) setMessage('Saved.')
  }

  async function onPdf() {
    // Open the tab inside the tap (browsers block it after an await), then save and fill it in.
    setError('')
    setMessage('')
    try {
      await openLink(async () => {
        const meeting = dirty || !form?.id ? await save() : form
        if (!meeting?.id) throw new Error('Fix the problems above, then try again.')
        setBusy(true)
        try {
          return (await previewPdf(meeting.id)).url
        } finally {
          setBusy(false)
        }
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not make the PDF.')
    }
  }

  async function onSend(recipients: string[], note: string) {
    setError('')
    setBusy(true)
    try {
      const meeting = dirty || !form?.id ? await save() : form
      if (!meeting?.id) {
        setDialog(null)
        return
      }
      const res = await emailMinutes(meeting.id, recipients, note)
      setForm(res.meeting)
      setSaved(JSON.stringify(res.meeting))
      setDialog(null)
      setMessage(`Emailed to ${res.count} ${res.count === 1 ? 'person' : 'people'}.`)
    } catch (err) {
      setDialog(null)
      setError(err instanceof Error ? err.message : 'Could not send the email.')
    } finally {
      setBusy(false)
    }
  }

  async function onDelete() {
    setDialog(null)
    if (!form?.id) return
    setBusy(true)
    try {
      await deleteMeeting(form.id)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the meeting.')
      setBusy(false)
    }
  }

  const lastEmail = form.emails?.[form.emails.length - 1]

  return (
    <section className="screen">
      <button type="button" className="back" onClick={() => (dirty ? setDialog('leave') : onClose())}>
        <IconBack /> Minutes
      </button>
      <h1>{year ? `${year} Annual Meeting` : 'Annual Meeting'}</h1>
      {lastEmail && (
        <p className="hint">Last emailed {longDateTime(lastEmail.at)} to {lastEmail.to.length} {lastEmail.to.length === 1 ? 'person' : 'people'}.</p>
      )}

      <fieldset className="plain">
        <legend>Meeting</legend>
        <div className="grid2">
          <label>Date<input type="date" value={form.meeting_date} onChange={(e) => set('meeting_date', e.target.value)} /></label>
          <label>Start time<input type="time" value={form.meeting_time} onChange={(e) => set('meeting_time', e.target.value)} /></label>
        </div>
        <label>Location<input value={form.location} maxLength={150} onChange={(e) => set('location', e.target.value)} /></label>
      </fieldset>

      <fieldset className="plain">
        <legend>Roll call</legend>
        <p className="hint">One row per property. Leave "Members present" empty for a property that was not represented. {quorumText(form.lots)}.</p>
        {form.lots.map((lot, i) => (
          <div key={i} className="sub-card">
            <label>Property address<input value={lot.address} maxLength={120} onChange={(e) => setLot(i, { address: e.target.value })} /></label>
            <label>Members present<input value={lot.members} maxLength={200} onChange={(e) => setLot(i, { members: e.target.value })} /></label>
            <div className="grid2">
              <label>Votes<input type="number" min={0} max={10} value={lot.votes} onChange={(e) => setLot(i, { votes: Number(e.target.value) })} /></label>
              <label className="check">
                <input type="checkbox" checked={lot.paid} onChange={(e) => setLot(i, { paid: e.target.checked })} />
                Assessment paid
              </label>
            </div>
            {form.lots.length > 1 && (
              <button type="button" className="danger" onClick={() => set('lots', form.lots.filter((_, n) => n !== i))}>Remove this property</button>
            )}
          </div>
        ))}
        <button type="button" onClick={() => set('lots', [...form.lots, { address: '', members: '', votes: 1, paid: true }])}>Add a property</button>
      </fieldset>

      <fieldset className="plain">
        <legend>Assessments</legend>
        <div className="grid2">
          <label>{year || 'This year'} assessment per household ($)
            <input inputMode="decimal" value={form.amount_current} onChange={(e) => set('amount_current', e.target.value)} />
          </label>
          <label>{year ? year + 1 : 'Next year'} assessment per lot ($)
            <input inputMode="decimal" value={form.amount_next} onChange={(e) => set('amount_next', e.target.value)} />
          </label>
        </div>
        <p className="hint">The minutes say the assessment was kept the same when both amounts match, and changed when they differ.</p>
      </fieldset>

      <fieldset className="plain">
        <legend>Maintenance and insurance</legend>
        <label>Landscaping and detention pond<textarea rows={4} value={form.landscaping_text} onChange={(e) => set('landscaping_text', e.target.value)} /></label>
        <label>Liability insurance<textarea rows={2} value={form.insurance_text} onChange={(e) => set('insurance_text', e.target.value)} /></label>
      </fieldset>

      <fieldset className="plain">
        <legend>Board of Directors</legend>
        <label className="check">
          <input type="checkbox" checked={form.board_unchanged} onChange={(e) => set('board_unchanged', e.target.checked)} />
          The board continues in its existing offices without change
        </label>
        {form.board.map((b, i) => (
          <div key={i} className="sub-card">
            <div className="grid2">
              <label>Office<input value={b.office} maxLength={60} onChange={(e) => setBoard(i, { office: e.target.value })} /></label>
              <label>Name<input value={b.name} maxLength={100} onChange={(e) => setBoard(i, { name: e.target.value })} /></label>
            </div>
            {form.board.length > 1 && (
              <button type="button" className="danger" onClick={() => set('board', form.board.filter((_, n) => n !== i))}>Remove this row</button>
            )}
          </div>
        ))}
        <button type="button" onClick={() => set('board', [...form.board, { office: '', name: '' }])}>Add an office</button>
      </fieldset>

      <fieldset className="plain">
        <legend>Covenants and restrictions</legend>
        <label>Wording in the minutes<textarea rows={4} value={form.covenants_text} onChange={(e) => set('covenants_text', e.target.value)} /></label>
      </fieldset>

      <fieldset className="plain">
        <legend>Other business (optional)</legend>
        <label>
          Anything else that was discussed or decided
          <textarea rows={5} value={form.other_business} onChange={(e) => set('other_business', e.target.value)} />
        </label>
        <p className="hint">Leave this empty to leave the section out. A blank line starts a new paragraph.</p>
      </fieldset>

      <fieldset className="plain">
        <legend>Adjournment</legend>
        <label>Time adjourned<input type="time" value={form.adjourn_time} onChange={(e) => set('adjourn_time', e.target.value)} /></label>
        <p className="hint">Leave empty to print a blank line to fill in by hand.</p>
      </fieldset>

      <fieldset className="plain">
        <legend>Signatures</legend>
        <p className="hint">Sign here to put the signature on the PDF, or leave a signature empty to sign a printed copy by hand.</p>
        {SIGNERS.map((s) => (
          <SignaturePad
            key={s.key}
            name={signerName(form, s.role, s.fallback)}
            role={s.role}
            value={form.signatures[s.key]}
            today={todayLocal()}
            onChange={(sig) => setSignature(s.key, sig)}
          />
        ))}
      </fieldset>

      {error && <p role="alert" className="error">{error}</p>}
      {message && <p role="status" className="ok-msg">{message}</p>}
      {dirty && <p className="hint">You have unsaved changes.</p>}

      <div className="actions">
        <button className="primary" disabled={busy} onClick={() => void onSave()}>{busy ? 'Working…' : 'Save'}</button>
        <button disabled={busy} onClick={() => void onPdf()}>Make PDF</button>
        <button disabled={busy} onClick={() => setDialog('email')}>Email the minutes</button>
        {form.id && <button className="danger" disabled={busy} onClick={() => setDialog('delete')}>Delete</button>}
      </div>

      {dialog === 'leave' && (
        <ConfirmDialog
          title="Leave without saving?"
          message="Your changes to these minutes have not been saved."
          confirmLabel="Leave"
          onConfirm={onClose}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          title="Delete these minutes?"
          message={`The ${year} minutes will be removed from the site. Copies already emailed are not affected. This cannot be undone.`}
          confirmLabel="Delete"
          onConfirm={() => void onDelete()}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog === 'email' && (
        <EmailDialog members={members} signed={signed} busy={busy} onSend={(r, n) => void onSend(r, n)} onCancel={() => setDialog(null)} />
      )}
    </section>
  )
}
