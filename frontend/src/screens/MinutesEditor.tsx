import { useEffect, useState } from 'react'
import { deleteMeeting, emailMinutes, getMeeting, listTemplates, newMeeting, previewPdf, saveMeeting } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EmailDialog } from '../components/EmailDialog'
import { Fold } from '../components/Fold'
import { TemplatePanel, type Ask } from '../components/TemplatePanel'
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
  type Layout,
  type Lot,
  type Meeting,
  type Member,
  type Signature,
  type SignerKey,
  type TemplateSection,
} from '../lib/minutes'

const todayLocal = () => new Date().toLocaleDateString('en-CA')
const newId = () => 'x' + Math.random().toString(36).slice(2, 10)
const move = <T,>(list: T[], i: number, by: -1 | 1): T[] => {
  const j = i + by
  if (j < 0 || j >= list.length) return list
  const next = [...list]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}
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
  // Every section starts closed; the keys are the section ids (plus meeting, template and signatures).
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const [editing, setEditing] = useState(false)
  const [templates, setTemplates] = useState<Layout[]>([])
  const [defaults, setDefaults] = useState<Layout | null>(null)
  const [templateError, setTemplateError] = useState('')
  const [asking, setAsking] = useState<{ title: string; message: string; confirmLabel: string; onConfirm: () => void } | null>(null)
  const pdf = usePdfDialog()

  useEffect(() => {
    let live = true
    listTemplates()
      .then((res) => {
        if (!live) return
        setTemplates(res.templates)
        setDefaults(res.default_template)
      })
      .catch(() => live && setTemplateError('The saved templates could not be loaded.'))
    return () => {
      live = false
    }
  }, [])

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

  const sections = form.template.sections
  const isOpen = (id: string) => !!opened[id]
  const toggle = (id: string) => setOpened((o) => ({ ...o, [id]: !o[id] }))
  const allIds = ['template', 'meeting', ...sections.map((s) => s.id), 'signatures']
  const allOpen = allIds.every(isOpen)
  const openAll = (on: boolean) => setOpened(Object.fromEntries(allIds.map((id) => [id, on])))
  const ask: Ask = (title, message, confirmLabel, onConfirm) => setAsking({ title, message, confirmLabel, onConfirm })

  const setSections = (next: TemplateSection[]) => set('template', { ...form.template, sections: next })
  const patchSection = (i: number, patch: Partial<TemplateSection>) => setSections(sections.map((s, n) => (n === i ? { ...s, ...patch } : s)))
  const setItems = (i: number, items: TemplateSection['items']) => patchSection(i, { items })
  const setText = (id: string, value: string) => set('texts', { ...form.texts, [id]: value })
  const insertSection = (section: TemplateSection) => {
    // New sections go before Adjournment, which closes the minutes.
    const at = sections.findIndex((s) => s.type === 'adjournment')
    const next = [...sections]
    next.splice(at < 0 ? next.length : at, 0, section)
    setSections(next)
    setOpened((o) => ({ ...o, [section.id]: true }))
  }
  // Loading a layout keeps what was typed for every sub section it shares; new ones start with the template's wording.
  const loadLayout = (layout: Layout) => {
    const copy: Layout = JSON.parse(JSON.stringify(layout))
    const texts = { ...form.texts }
    for (const s of copy.sections) for (const it of s.items) texts[it.id] = form.texts[it.id]?.trim() ? form.texts[it.id] : it.text
    setForm({ ...form, template: copy, texts })
  }
  const missingBuiltIns = (defaults?.sections ?? []).filter((d) => d.type !== 'text' && !sections.some((s) => s.type === d.type))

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

      <div className="fold-tools">
        <button type="button" className="link" onClick={() => openAll(!allOpen)}>{allOpen ? 'Collapse all' : 'Expand all'}</button>
      </div>

      <Fold id="template" title={`Template: ${form.template.name}`} open={isOpen('template')} onToggle={() => toggle('template')}>
        {templateError && <p role="alert" className="error">{templateError}</p>}
        <TemplatePanel
          layout={form.template}
          texts={form.texts}
          defaults={defaults}
          templates={templates}
          editing={editing}
          onEditing={(on) => {
            setEditing(on)
            if (on) openAll(true)
          }}
          onLoad={loadLayout}
          onCurrent={(layout) => set('template', layout)}
          onTemplates={setTemplates}
          ask={ask}
        />
      </Fold>

      <Fold id="meeting" title="Meeting" open={isOpen('meeting')} onToggle={() => toggle('meeting')}>
        <div className="grid2">
          <label>Date<input type="date" value={form.meeting_date} onChange={(e) => set('meeting_date', e.target.value)} /></label>
          <label>Start time<input type="time" value={form.meeting_time} onChange={(e) => set('meeting_time', e.target.value)} /></label>
        </div>
        <label>Location<input value={form.location} maxLength={150} onChange={(e) => set('location', e.target.value)} /></label>
      </Fold>

      {sections.map((sec, i) => (
        <Fold key={sec.id} id={sec.id} title={sec.title} open={isOpen(sec.id)} onToggle={() => toggle(sec.id)}>
          {editing && (
            <div className="layout-box">
              <label>
                Section title
                <input value={sec.title} maxLength={100} onChange={(e) => patchSection(i, { title: e.target.value })} />
              </label>
              <div className="row">
                <button type="button" disabled={i === 0} aria-label={`Move ${sec.title} up`} onClick={() => setSections(move(sections, i, -1))}>Move up</button>
                <button type="button" disabled={i === sections.length - 1} aria-label={`Move ${sec.title} down`} onClick={() => setSections(move(sections, i, 1))}>Move down</button>
                <button
                  type="button"
                  className="danger"
                  aria-label={`Remove section ${sec.title}`}
                  onClick={() =>
                    ask(`Remove "${sec.title}"?`, 'The section is taken out of these minutes. Wording typed in it is lost when you save.', 'Remove', () =>
                      setSections(sections.filter((_, n) => n !== i)))
                  }
                >
                  Remove section
                </button>
              </div>
            </div>
          )}

          {sec.type === 'call_to_order' && <p className="hint">Written automatically from the date, start time and location in the Meeting section.</p>}

          {sec.type === 'roll_call' && (
            <>
              <p className="hint">One row per property. Tick the members who were present, or leave all unticked for a property that was not represented. {quorumText(form.lots)}.</p>
              {form.lots.map((lot, n) => (
                <RollCallRow
                  key={n}
                  lot={lot}
                  members={members}
                  takenProperties={form.lots.filter((_, k) => k !== n).map((l) => propertyOf(l.address))}
                  canRemove={form.lots.length > 1}
                  onChange={(patch) => setLot(n, patch)}
                  onRemove={() => set('lots', form.lots.filter((_, k) => k !== n))}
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
            </>
          )}

          {sec.type === 'assessments' && (
            <>
              <div className="grid2">
                <label>{year || 'This year'} assessment per household ($)
                  <input inputMode="decimal" value={form.amount_current} onChange={(e) => set('amount_current', e.target.value)} />
                </label>
                <label>{year ? year + 1 : 'Next year'} assessment per lot ($)
                  <input inputMode="decimal" value={form.amount_next} onChange={(e) => set('amount_next', e.target.value)} />
                </label>
              </div>
              <p className="hint">The minutes say the assessment was kept the same when both amounts match, and changed when they differ.</p>
            </>
          )}

          {sec.type === 'board' && (
            <>
              <label className="check">
                <input type="checkbox" checked={form.board_unchanged} onChange={(e) => set('board_unchanged', e.target.checked)} />
                The board continues in its existing offices without change
              </label>
              {form.board.map((b, n) => (
                <BoardRow
                  key={n}
                  row={b}
                  members={members}
                  takenOffices={form.board.filter((_, k) => k !== n).map((r) => r.office)}
                  canRemove={form.board.length > 1}
                  onChange={(patch) => setBoard(n, patch)}
                  onRemove={() => set('board', form.board.filter((_, k) => k !== n))}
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
            </>
          )}

          {sec.type === 'adjournment' && (
            <>
              <label>Time adjourned<input type="time" value={form.adjourn_time} onChange={(e) => set('adjourn_time', e.target.value)} /></label>
              <p className="hint">Leave empty to print a blank line to fill in by hand.</p>
            </>
          )}

          {sec.type === 'text' && (
            <>
              {sec.items.map((it, n) => (
                <div key={it.id} className={editing ? 'layout-box' : 'plain-stack'}>
                  {editing && (
                    <>
                      <label>
                        Sub section title
                        <input value={it.heading} maxLength={100} onChange={(e) => setItems(i, sec.items.map((x, k) => (k === n ? { ...x, heading: e.target.value } : x)))} />
                      </label>
                      <div className="row">
                        <button type="button" disabled={n === 0} aria-label={`Move ${it.heading || 'sub section'} up`} onClick={() => setItems(i, move(sec.items, n, -1))}>Move up</button>
                        <button type="button" disabled={n === sec.items.length - 1} aria-label={`Move ${it.heading || 'sub section'} down`} onClick={() => setItems(i, move(sec.items, n, 1))}>Move down</button>
                        <button
                          type="button"
                          className="danger"
                          aria-label={`Remove sub section ${it.heading || n + 1}`}
                          onClick={() =>
                            ask(`Remove "${it.heading || 'this sub section'}"?`, 'It is taken out of these minutes. Wording typed in it is lost when you save.', 'Remove', () =>
                              setItems(i, sec.items.filter((_, k) => k !== n)))
                          }
                        >
                          Remove
                        </button>
                      </div>
                    </>
                  )}
                  <label>
                    {it.heading || sec.title}
                    <textarea rows={4} value={form.texts[it.id] ?? ''} onChange={(e) => setText(it.id, e.target.value)} />
                  </label>
                </div>
              ))}
              {editing && (
                <button type="button" onClick={() => setItems(i, [...sec.items, { id: newId(), heading: '', text: '' }])}>Add a sub section</button>
              )}
              <p className="hint">Leave a sub section empty to leave it out of the minutes. A blank line starts a new paragraph.</p>
            </>
          )}
        </Fold>
      ))}

      {editing && (
        <div className="layout-box">
          <button
            type="button"
            onClick={() => insertSection({ id: newId(), type: 'text', title: 'New section', items: [{ id: newId(), heading: '', text: '' }] })}
          >
            Add a section
          </button>
          {missingBuiltIns.map((d) => (
            <button key={d.type} type="button" onClick={() => insertSection({ ...d, id: newId() })}>
              {`Add back "${d.title}"`}
            </button>
          ))}
        </div>
      )}

      <Fold id="signatures" title="Signatures" open={isOpen('signatures')} onToggle={() => toggle('signatures')}>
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
      </Fold>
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
      {asking && (
        <ConfirmDialog
          title={asking.title}
          message={asking.message}
          confirmLabel={asking.confirmLabel}
          onConfirm={() => {
            const run = asking.onConfirm
            setAsking(null)
            run()
          }}
          onCancel={() => setAsking(null)}
        />
      )}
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
