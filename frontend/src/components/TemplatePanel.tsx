import { useState } from 'react'
import { deleteTemplate, saveTemplate } from '../api'
import type { Layout, TemplateSection } from '../lib/minutes'

export type Ask = (title: string, message: string, confirmLabel: string, onConfirm: () => void) => void

// What a layout looks like without the typed wording, to tell whether it was changed.
const shape = (sections: TemplateSection[]) =>
  JSON.stringify(sections.map((s) => ({ id: s.id, type: s.type, title: s.title, items: s.items.map((i) => ({ id: i.id, heading: i.heading })) })))

// A layout to save, with the wording currently typed into the minutes as its starting text.
const withTexts = (sections: TemplateSection[], texts: Record<string, string>): TemplateSection[] =>
  sections.map((s) => ({ ...s, items: s.items.map((i) => ({ ...i, text: texts[i.id] ?? i.text })) }))

export function TemplatePanel({
  layout,
  texts,
  defaults,
  templates,
  editing,
  onEditing,
  onLoad,
  onCurrent,
  onTemplates,
  ask,
}: {
  layout: Layout
  texts: Record<string, string>
  defaults: Layout | null
  templates: Layout[]
  editing: boolean
  onEditing: (on: boolean) => void
  onLoad: (layout: Layout) => void
  onCurrent: (layout: Layout) => void
  onTemplates: (templates: Layout[]) => void
  ask: Ask
}) {
  const [naming, setNaming] = useState(false)
  const [newName, setNewName] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameTo, setRenameTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  const isDefault = layout.id === 'default'
  const base = isDefault ? defaults : templates.find((t) => t.id === layout.id)
  const changed = !!base && shape(base.sections) !== shape(layout.sections)
  const status = !base
    ? isDefault
      ? ''
      : 'This layout is not saved as a template. Use "Save as new template" to keep it.'
    : changed
      ? `Changed from the ${isDefault ? 'built-in Default' : `"${base.name}"`} template. The change applies to these minutes only until you save it as a template.`
      : `Using the ${isDefault ? 'built-in Default' : `"${base.name}"`} template.`

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setError('')
    setNote('')
    try {
      await work()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const saveNew = () =>
    run(async () => {
      const res = await saveTemplate(newName, withTexts(layout.sections, texts))
      if (res.saved) onCurrent(res.saved)
      onTemplates(res.templates)
      setNaming(false)
      setNewName('')
      setNote(`Saved as "${res.saved?.name}".`)
    })

  const update = () =>
    run(async () => {
      if (!base) return
      const res = await saveTemplate(base.name, withTexts(layout.sections, texts), layout.id)
      if (res.saved) onCurrent(res.saved)
      onTemplates(res.templates)
      setNote(`Updated "${base.name}".`)
    })

  const rename = (t: Layout) =>
    run(async () => {
      const res = await saveTemplate(renameTo, t.sections, t.id)
      onTemplates(res.templates)
      if (layout.id === t.id) onCurrent({ ...layout, name: res.saved?.name ?? renameTo })
      setRenaming(null)
      setNote(`Renamed to "${res.saved?.name}".`)
    })

  const remove = (t: Layout) =>
    run(async () => {
      onTemplates((await deleteTemplate(t.id)).templates)
      setNote(`Deleted "${t.name}".`)
    })

  return (
    <>
      <p className="hint">
        A template is the list of sections and sub sections these minutes are written with. {status}
      </p>
      <div className="row wrap">
        <button type="button" aria-pressed={editing} onClick={() => onEditing(!editing)}>
          {editing ? 'Done editing layout' : 'Edit layout'}
        </button>
        <button type="button" disabled={busy || naming} onClick={() => setNaming(true)}>Save as new template</button>
        {!isDefault && base && (
          <button type="button" disabled={busy || !changed} onClick={() => void update()}>Update "{base.name}"</button>
        )}
        <button
          type="button"
          disabled={busy || !defaults || (isDefault && !changed)}
          onClick={() =>
            defaults &&
            ask('Go back to the Default template?', 'The sections return to the built-in Default layout. What you have typed is kept.', 'Use Default', () => onLoad(defaults))
          }
        >
          Revert to Default
        </button>
      </div>

      {naming && (
        <form
          className="layout-box"
          onSubmit={(e) => {
            e.preventDefault()
            void saveNew()
          }}
        >
          <label>
            Template name
            <input value={newName} maxLength={60} autoFocus onChange={(e) => setNewName(e.target.value)} />
          </label>
          <p className="hint">The sections, and the wording typed into them now, become the starting point for this template.</p>
          <div className="row">
            <button type="button" disabled={busy} onClick={() => setNaming(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={busy || !newName.trim()}>Save template</button>
          </div>
        </form>
      )}

      <h3>Templates</h3>
      <ul className="template-list">
        <li>
          <span className="name">Default <span className="sub">Built in, cannot be changed</span></span>
          <button type="button" aria-label="Load Default" disabled={!defaults || busy} onClick={() => defaults && onLoad(defaults)}>Load</button>
        </li>
        {templates.map((t) => (
          <li key={t.id}>
            <span className="name">{t.name}</span>
            <button type="button" aria-label={`Load ${t.name}`} disabled={busy} onClick={() => onLoad(t)}>Load</button>
            <button
              type="button"
              aria-label={`Rename ${t.name}`}
              disabled={busy}
              onClick={() => {
                setRenaming(t.id)
                setRenameTo(t.name)
              }}
            >
              Rename
            </button>
            <button
              type="button"
              className="danger"
              aria-label={`Delete ${t.name}`}
              disabled={busy}
              onClick={() => ask(`Delete "${t.name}"?`, 'The template is removed. Minutes already written with it keep their sections.', 'Delete', () => void remove(t))}
            >
              Delete
            </button>
            {renaming === t.id && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void rename(t)
                }}
              >
                <input aria-label="New template name" value={renameTo} maxLength={60} autoFocus onChange={(e) => setRenameTo(e.target.value)} />
                <button type="button" onClick={() => setRenaming(null)}>Cancel</button>
                <button type="submit" className="primary" disabled={busy || !renameTo.trim()}>Save</button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {templates.length === 0 && <p className="hint">No templates saved yet. Change the layout, then choose Save as new template.</p>}
      <p className="hint">Loading a template changes the sections of these minutes. What you have typed is kept where a sub section matches.</p>
      {error && <p role="alert" className="error">{error}</p>}
      {note && <p role="status" className="ok-msg">{note}</p>}
    </>
  )
}
