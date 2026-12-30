import { useEffect, useState } from 'react'
import { deleteMeeting, emailMinutes, getMeeting, newMeeting, previewPdf, saveMeeting } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EmailDialog } from '../components/EmailDialog'
import { IconBack } from '../components/Icons'
import { BoardRow } from '../components/BoardRow'
import { RollCallRow } from '../components/RollCallRow'
import { SignaturePad } from '../components/SignaturePad'
import { usePdfDialog } from '../components/usePdfDialog'
import {
  BOARD_OFFICES,
  fullAddress,
  longDateTime,
  memberLabel,
  PROPERTIES,
  propertyOf,
  quorumText,
  SIGNERS,
  signerName,
  type BoardRow as BoardRowData,
  type Lot,
  type Meeting,
  type Member,
  type Signature,
  type SignerKey,
} from '../lib/minutes'

const todayLocal = () => new Date().toLocaleDateString('en-CA')
const signedBoth = (m: Meeting) => SIGNERS.every((s) => m.signatures[s.key].kind !== '')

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
  const pdf = usePdfDialog()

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
  const signed = signedBoth(form)

  const set = <K extends keyof Meeting>(key: K, value: Meeting[K]) => setForm({ ...form, [key]: value })
  const setLot = (i: number, patch: Partial<Lot>) => set('lots', form.lots.map((l, n) => (n === i ? { ...l, ...patch } : l)))
  const setBoard = (i: number, patch: Partial<BoardRowData>) => set('board', form.board.map((b, n) => (n === i ? { ...b, ...patch } : b)))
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
      if (res.filing_failed) setError('Saved, but the signed PDF could not be filed in Documents. Save again to retry.')
      else if (signedBoth(res.meeting)) setMessage('Saved. The signed PDF is filed in Documents under Meeting Minutes.')
      return res.meeting
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Try again.')
      return null
    } finally {
      setBusy(false)
    }
  }

  async function onSave() {
    if (await save()) setMessage((prev) => prev || 'Saved.')
  }

  async function onPdf() {
    setError('')
    setMessage('')
    await pdf.run('Making your PDF', async () => {
      // Unsaved changes are saved first so the PDF shows what is on screen.
      const meeting = dirty || !form?.id ? await save() : form
      if (!meeting?.id) throw new Error('The minutes could not be saved, so no PDF was made. Fix the problem shown on the form, then try again.')
      setBusy(true)
      try {
        return (await previewPdf(meeting.id)).url
      } finally {
        setBusy(false)
      }
    })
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
        <p className="hint">One row per property. Tick the members who were present, or leave all unticked for a property that was not represented. {quorumText(form.lots)}.</p>
        {form.lots.map((lot, i) => (
          <RollCallRow
            key={i}
            lot={lot}
            members={members}
            takenProperties={form.lots.filter((_, n) => n !== i).map((l) => propertyOf(l.address))}
            canRemove={form.lots.length > 1}
            onChange={(patch) => setLot(i, patch)}
            onRemove={() => set('lots', form.lots.filter((_, n) => n !== i))}
          />
        ))}
        <button
          type="button"
          disabled={form.lots.length >= PROPERTIES.length}
          onClick={() => {
            const free = PROPERTIES.find((p) => !form.lots.some((l) => propertyOf(l.address) === p))
            set('lots', [...form.lots, { address: free ? fullAddress(free) : '', members: '', votes: 1, paid: true }])
          }}
        >
          Add a property
        </button>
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
          <BoardRow
            key={i}
            row={b}
            members={members}
            takenOffices={form.board.filter((_, n) => n !== i).map((r) => r.office)}
            canRemove={form.board.length > 1}
            onChange={(patch) => setBoard(i, patch)}
            onRemove={() => set('board', form.board.filter((_, n) => n !== i))}
          />
        ))}
        <button
          type="button"
          disabled={form.board.length >= BOARD_OFFICES.length}
          onClick={() => {
            const office = BOARD_OFFICES.find((o) => !form.board.some((r) => r.office === o)) ?? ''
            const holder = members.find((m) => m.role === office)
            set('board', [...form.board, { office, name: holder ? memberLabel(holder) : '' }])
          }}
        >
          Add an office
        </button>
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
        <p className="hint">Sign here to put the signature on the PDF, or leave a signature empty to sign a printed copy by hand. When both signatures are saved, the signed PDF is filed in Documents under Meeting Minutes.{' '}
          {signed ? (form.filed_key ? 'It has been filed.' : 'Both are signed. Save to file it.') : 'It is filed once both officers have signed and the minutes are saved.'}</p>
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

      {pdf.dialog}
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
