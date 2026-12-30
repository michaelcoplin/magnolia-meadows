import { useState } from 'react'
import { AuthError, confirmForgotPassword, forgotPassword, setNewPassword, signIn } from '../lib/auth'
import { HouseLogo } from './Icons'

type Mode = 'signin' | 'new-password' | 'forgot' | 'reset'

export function Login({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [session, setSession] = useState('')
  const [newPassword, setNew] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)
    try {
      if (mode === 'signin') {
        const result = await signIn(email, password)
        if (result.status === 'new-password') {
          setSession(result.session)
          setMode('new-password')
        } else onDone()
      } else if (mode === 'new-password') {
        await setNewPassword(email, session, newPassword)
        onDone()
      } else if (mode === 'forgot') {
        await forgotPassword(email)
        setMessage('If that email has an account, a code was sent to it.')
        setMode('reset')
      } else {
        await confirmForgotPassword(email, code, newPassword)
        setPassword('')
        setNew('')
        setCode('')
        setMessage('Your password was changed. Sign in with the new one.')
        setMode('signin')
      }
    } catch (err) {
      setError(err instanceof AuthError ? err.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const go = (m: Mode) => {
    setMode(m)
    setError('')
    setMessage('')
  }

  const title = { signin: 'Sign in', 'new-password': 'Choose a new password', forgot: 'Forgot your password?', reset: 'Enter the code' }[mode]
  const submitLabel = {
    signin: 'Sign in',
    'new-password': 'Save password and sign in',
    forgot: 'Email me a code',
    reset: 'Change password',
  }[mode]
  const passwordRules = 'Use at least 12 characters with upper and lower case letters, a number and a symbol.'

  return (
    <main className="login">
      <div className="brand">
        <span className="brand-mark"><HouseLogo /></span>
        <h1>Magnolia Meadows HOA</h1>
        <p>Meeting minutes and documents</p>
      </div>
      <form onSubmit={submit} className="login-card">
        <h2>{title}</h2>
        {(mode === 'signin' || mode === 'forgot' || mode === 'reset') && (
          <label>
            Email
            <input type="email" autoComplete="username" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
        )}
        {mode === 'signin' && (
          <label>
            Password
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
        )}
        {mode === 'reset' && (
          <label>
            Code from the email
            <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
          </label>
        )}
        {(mode === 'new-password' || mode === 'reset') && (
          <>
            <p className="hint">{passwordRules}</p>
            <label>
              New password
              <input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNew(e.target.value)} required />
            </label>
          </>
        )}
        {error && <p role="alert" className="error">{error}</p>}
        {message && <p role="status" className="ok-msg">{message}</p>}
        <button className="primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : submitLabel}</button>
        {mode === 'signin' && (
          <button type="button" className="link" onClick={() => go('forgot')}>Forgot your password?</button>
        )}
        {(mode === 'forgot' || mode === 'reset') && (
          <button type="button" className="link" onClick={() => go('signin')}>Back to sign in</button>
        )}
      </form>
    </main>
  )
}
