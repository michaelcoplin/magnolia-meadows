// Sign-in against this app's own Cognito user pool, straight from the browser.
//
// There is no redirect to a hosted login page: an installed iPhone home-screen
// app handles redirects to another site badly, and a plain form works everywhere.
// Tokens live in localStorage so the app stays signed in between launches (the
// refresh token lasts 30 days). The server always verifies the token itself.

const KEY = 'hoa.tokens'

type Tokens = { id_token: string; access_token: string; refresh_token: string; expires_at: number }

export const authConfig = {
  region: (import.meta.env.VITE_COGNITO_REGION as string | undefined) ?? 'us-east-2',
  clientId: (import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined) ?? '',
}

export class AuthError extends Error {}

export type SignInResult = { status: 'signed-in' } | { status: 'new-password'; session: string }

async function idp(target: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  let res: Response
  try {
    res = await fetch(`https://cognito-idp.${authConfig.region}.amazonaws.com/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-amz-json-1.1',
        'X-Amz-Target': `AWSCognitoIdentityProviderService.${target}`,
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new AuthError('Could not reach the sign-in service. Check your connection.')
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const type = String(data.__type ?? '')
    if (type.includes('NotAuthorizedException') || type.includes('UserNotFoundException')) {
      throw new AuthError('Incorrect email or password.')
    }
    if (type.includes('InvalidPasswordException')) {
      throw new AuthError(String(data.message ?? 'That password does not meet the requirements.'))
    }
    if (type.includes('CodeMismatchException') || type.includes('ExpiredCodeException')) {
      throw new AuthError('That code is wrong or has expired. Request a new one.')
    }
    if (type.includes('TooManyRequestsException') || type.includes('LimitExceededException')) {
      throw new AuthError('Too many attempts. Wait a minute and try again.')
    }
    throw new AuthError('That did not work. Try again.')
  }
  return data
}

function store(result: Record<string, unknown>, previous?: Tokens): void {
  const tokens: Tokens = {
    id_token: String(result.IdToken),
    access_token: String(result.AccessToken ?? previous?.access_token ?? ''),
    refresh_token: String(result.RefreshToken ?? previous?.refresh_token ?? ''),
    expires_at: Date.now() + Number(result.ExpiresIn ?? 3600) * 1000,
  }
  localStorage.setItem(KEY, JSON.stringify(tokens))
}

function read(): Tokens | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Tokens) : null
  } catch {
    return null
  }
}

function finish(data: Record<string, unknown>): SignInResult {
  if (data.ChallengeName === 'NEW_PASSWORD_REQUIRED') {
    return { status: 'new-password', session: String(data.Session) }
  }
  const result = data.AuthenticationResult as Record<string, unknown> | undefined
  if (!result) throw new AuthError('Sign-in failed. Try again.')
  store(result)
  return { status: 'signed-in' }
}

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const data = await idp('InitiateAuth', {
    AuthFlow: 'USER_PASSWORD_AUTH',
    ClientId: authConfig.clientId,
    AuthParameters: { USERNAME: email.trim(), PASSWORD: password },
  })
  return finish(data)
}

// First sign-in with the temporary password from the invitation email (or after an admin reset).
export async function setNewPassword(email: string, session: string, newPassword: string): Promise<SignInResult> {
  const data = await idp('RespondToAuthChallenge', {
    ChallengeName: 'NEW_PASSWORD_REQUIRED',
    ClientId: authConfig.clientId,
    Session: session,
    ChallengeResponses: { USERNAME: email.trim(), NEW_PASSWORD: newPassword },
  })
  return finish(data)
}

// "Forgot password": Cognito emails a code, then the code and a new password finish it.
export async function forgotPassword(email: string): Promise<void> {
  await idp('ForgotPassword', { ClientId: authConfig.clientId, Username: email.trim() })
}

export async function confirmForgotPassword(email: string, code: string, newPassword: string): Promise<void> {
  await idp('ConfirmForgotPassword', {
    ClientId: authConfig.clientId,
    Username: email.trim(),
    ConfirmationCode: code.trim(),
    Password: newPassword,
  })
}

export function isSignedIn(): boolean {
  return read() !== null
}

// Fresh tokens, refreshed when about to expire. Null when the session is over.
async function fresh(): Promise<Tokens | null> {
  const tokens = read()
  if (!tokens) return null
  if (tokens.expires_at - Date.now() > 60_000) return tokens
  try {
    const data = await idp('InitiateAuth', {
      AuthFlow: 'REFRESH_TOKEN_AUTH',
      ClientId: authConfig.clientId,
      AuthParameters: { REFRESH_TOKEN: tokens.refresh_token },
    })
    store(data.AuthenticationResult as Record<string, unknown>, tokens)
    return read()
  } catch (err) {
    // Only a rejected refresh token ends the session; a dropped connection does not.
    if (err instanceof AuthError && err.message.startsWith('Incorrect')) localStorage.removeItem(KEY)
    return null
  }
}

export async function getIdToken(): Promise<string | null> {
  return (await fresh())?.id_token ?? null
}

// Change your own password while signed in.
export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  const tokens = await fresh()
  if (!tokens?.access_token) throw new AuthError('Please sign out and sign in again, then retry.')
  await idp('ChangePassword', {
    AccessToken: tokens.access_token,
    PreviousPassword: oldPassword,
    ProposedPassword: newPassword,
  })
}

// Sign out: forget the tokens here and, best effort, revoke the refresh token at Cognito.
export function signOut(): void {
  const tokens = read()
  localStorage.removeItem(KEY)
  if (tokens?.refresh_token) {
    void idp('RevokeToken', { ClientId: authConfig.clientId, Token: tokens.refresh_token }).catch(() => undefined)
  }
}
