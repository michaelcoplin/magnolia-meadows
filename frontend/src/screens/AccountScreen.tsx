import { useState } from 'react'
import { AuthError, changePassword } from '../lib/auth'

export function AccountScreen({ me, onSignOut }: { me: string; onSignOut: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setMessage('')
    if (next !== again) {
      setError('The two new passwords do not match.')
      return
    }
    setBusy(true)
    try {
      await changePassword(current, next)
      setCurrent('')
      setNext('')
      setAgain('')
      setMessage('Your password was changed.')
    } catch (err) {
      setError(err instanceof AuthError ? err.message.replace('Incorrect email or password.', 'Your current password is incorrect.') : 'Could not change the password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="screen">
      <h1>Account</h1>
      <p className="hint">Signed in as <strong>{me || 'unknown'}</strong>. This email is your user ID.</p>

      <form onSubmit={submit} className="card-form">
        <h2>Change password</h2>
        <label>
          Current password
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </label>
        <label>
          New password
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
        </label>
        <label>
          New password again
          <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
        </label>
        <p className="hint">At least 12 characters, with upper and lower case letters, a number and a symbol.</p>
        {error && <p role="alert" className="error">{error}</p>}
        {message && <p role="status" className="ok-msg">{message}</p>}
        <button className="primary" type="submit" disabled={busy}>{busy ? 'Savingâ€¦' : 'Change password'}</button>
      </form>

      <button type="button" className="danger" onClick={onSignOut}>Sign out</button>
    </section>
  )
}
