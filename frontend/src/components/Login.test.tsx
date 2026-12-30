import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  signIn: vi.fn(),
  setNewPassword: vi.fn(),
  forgotPassword: vi.fn(),
  confirmForgotPassword: vi.fn(),
}))
vi.mock('../lib/auth', async (original) => ({ ...(await original<typeof import('../lib/auth')>()), ...auth }))

import { AuthError } from '../lib/auth'
import { Login } from './Login'

beforeEach(() => Object.values(auth).forEach((m) => m.mockReset()))
afterEach(cleanup)

describe('Login', () => {
  it('shows the HOA heading and signs in', async () => {
    const done = vi.fn()
    auth.signIn.mockResolvedValue({ status: 'signed-in' })
    render(<Login onDone={done} />)
    expect(screen.getByRole('heading', { name: 'Magnolia Meadows HOA' })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'secret-password')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(done).toHaveBeenCalled())
    expect(auth.signIn).toHaveBeenCalledWith('me@example.com', 'secret-password')
  })

  it('shows a wrong password message', async () => {
    auth.signIn.mockRejectedValue(new AuthError('Incorrect email or password.'))
    render(<Login onDone={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'nope')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.')
  })

  it('asks for a new password after a temporary one', async () => {
    const done = vi.fn()
    auth.signIn.mockResolvedValue({ status: 'new-password', session: 'sess' })
    auth.setNewPassword.mockResolvedValue({ status: 'signed-in' })
    render(<Login onDone={done} />)
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'temp')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await userEvent.type(await screen.findByLabelText('New password'), 'Brand-new-pass-1!')
    await userEvent.click(screen.getByRole('button', { name: 'Save password and sign in' }))
    await waitFor(() => expect(done).toHaveBeenCalled())
    expect(auth.setNewPassword).toHaveBeenCalledWith('me@example.com', 'sess', 'Brand-new-pass-1!')
  })

  it('walks through forgot password: email, code, new password, back to sign in', async () => {
    auth.forgotPassword.mockResolvedValue(undefined)
    auth.confirmForgotPassword.mockResolvedValue(undefined)
    render(<Login onDone={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forgot your password?' }))
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }))
    await userEvent.type(await screen.findByLabelText('Code from the email'), '123456')
    await userEvent.type(screen.getByLabelText('New password'), 'Brand-new-pass-1!')
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
    await waitFor(() => expect(auth.confirmForgotPassword).toHaveBeenCalledWith('me@example.com', '123456', 'Brand-new-pass-1!'))
    expect(await screen.findByRole('status')).toHaveTextContent('Your password was changed')
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })
})
