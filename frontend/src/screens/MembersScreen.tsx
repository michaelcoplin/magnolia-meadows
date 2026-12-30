import { useEffect, useState } from 'react'
import { listUsers, userAction, type AppUser, type UserAction } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'

type Pending = { kind: 'delete' | 'reset_password'; user: AppUser }

function statusText(status: string): string {
  if (status === 'FORCE_CHANGE_PASSWORD') return 'Has not signed in yet'
  if (status === 'CONFIRMED') return 'Active'
  return status.toLowerCase().replaceAll('_', ' ')
}

export function MembersScreen({ me, onChanged }: { me: string; onChanged: () => void }) {
  const [users, setUsers] = useState<AppUser[] | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [editing, setEditing] = useState<AppUser | null>(null)
  const [editName, setEditName] = useState('')
  const [editEmail, setEditEmail] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)

  useEffect(() => {
    let live = true
    listUsers()
      .then((res) => live && setUsers(res.users))
      .catch((err) => live && setError(err instanceof Error ? err.message : 'Could not load the members.'))
    return () => {
      live = false
    }
  }, [])

  async function run(body: UserAction, done: string) {
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const res = await userAction(body)
      setUsers(res.users)
      setMessage(done)
      onChanged()
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const target = email.trim()
    if (await run({ action: 'create', email: target, name: name.trim() }, `${name.trim()} was added. They were emailed a temporary password.`)) {
      setName('')
      setEmail('')
    }
  }

  function startEdit(u: AppUser) {
    setEditing(u)
    setEditName(u.name)
    setEditEmail(u.email)
    setError('')
    setMessage('')
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editing) return
    const ok = await run(
      { action: 'update', email: editing.email, new_email: editEmail.trim(), name: editName.trim() },
      `${editName.trim()} was updated.`,
    )
    if (ok) setEditing(null)
  }

  async function confirmed() {
    if (!pending) return
    const { kind, user } = pending
    setPending(null)
    const label = user.name || user.email
    if (kind === 'delete') await run({ action: 'delete', email: user.email }, `${label} was removed.`)
    else await run({ action: 'reset_password', email: user.email }, `A temporary password was emailed to ${label}.`)
  }

  return (
    <section className="screen">
      <h1>Members</h1>
      <p className="hint">
        Members sign in with their email and password. Everyone listed here can fill in and sign the minutes, open the
        documents, and is offered as a recipient when the minutes are emailed.
      </p>

      {users === null && !error && <p className="hint">Loading…</p>}
      <ul className="people">
        {users?.map((u) => {
          const mine = u.email.toLowerCase() === me.toLowerCase()
          const label = u.name || u.email
          return (
            <li key={u.email} className="person">
              <div>
                <strong>{label}</strong>
                {mine && <em> (you)</em>}
                <span className="sub">{u.email}</span>
                <span className="sub">{statusText(u.status)}</span>
              </div>
              <div className="row wrap">
                <button type="button" disabled={busy} onClick={() => startEdit(u)} aria-label={`Edit ${label}`}>Edit</button>
                {!mine && (
                  <>
                    <button type="button" disabled={busy} onClick={() => setPending({ kind: 'reset_password', user: u })} aria-label={`Reset password for ${label}`}>
                      Reset password
                    </button>
                    <button type="button" className="danger" disabled={busy} onClick={() => setPending({ kind: 'delete', user: u })} aria-label={`Remove ${label}`}>
                      Remove
                    </button>
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      <form onSubmit={add} className="card-form">
        <h2>Add a member</h2>
        <label>
          Name
          <input value={name} maxLength={100} autoComplete="off" onChange={(e) => setName(e.target.value)} required />
        </label>
        <label>
          Email address
          <input type="email" inputMode="email" autoCapitalize="none" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <p className="hint">They get an email with a temporary password and choose their own when they first sign in.</p>
        <button className="primary" type="submit" disabled={busy}>Add and send invitation</button>
      </form>

      {error && <p role="alert" className="error">{error}</p>}
      {message && <p role="status" className="ok-msg">{message}</p>}

      {editing && (
        <div className="backdrop" onClick={() => setEditing(null)}>
          <form role="dialog" aria-modal="true" aria-label="Edit member" className="dialog" onClick={(e) => e.stopPropagation()} onSubmit={saveEdit}>
            <h2>Edit member</h2>
            <label>
              Name
              <input value={editName} maxLength={100} onChange={(e) => setEditName(e.target.value)} required />
            </label>
            <label>
              Email address
              <input type="email" inputMode="email" autoCapitalize="none" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} required />
            </label>
            <p className="hint">The email is also how they sign in. If you change it, they sign in with the new one.</p>
            <div className="row">
              <button type="button" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="primary" disabled={busy}>Save</button>
            </div>
          </form>
        </div>
      )}

      {pending && (
        <ConfirmDialog
          title={pending.kind === 'delete' ? 'Remove this member?' : 'Reset this password?'}
          message={
            pending.kind === 'delete'
              ? `${pending.user.name || pending.user.email} will no longer be able to sign in or receive the minutes by email. Saved minutes are not affected.`
              : `${pending.user.name || pending.user.email} will get an email with a temporary password and must choose a new one at their next sign-in.`
          }
          confirmLabel={pending.kind === 'delete' ? 'Remove' : 'Reset and email'}
          tone={pending.kind === 'delete' ? 'danger' : 'primary'}
          onConfirm={() => void confirmed()}
          onCancel={() => setPending(null)}
        />
      )}
    </section>
  )
}
