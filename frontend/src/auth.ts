import {
  AuthenticationDetails, CognitoUser, CognitoUserAttribute, CognitoUserPool,
  type CognitoUserSession,
} from 'amazon-cognito-identity-js';
import { CONFIG, AUTH_CONFIGURED } from './config.js';

/* In-page SRP auth against Amazon Cognito (ap-southeast-2).
   The library persists tokens in localStorage; getSession() refreshes them
   with the refresh token when the id token has expired. */

export interface AuthUser { email: string; name?: string; sub?: string }

let pool: CognitoUserPool | null = null;
function getPool(): CognitoUserPool {
  if (!AUTH_CONFIGURED) {
    throw new AuthError('NotConfigured',
      'Sign-in is not configured in this build yet (missing Cognito pool/client id). The public demo works without an account.');
  }
  pool ??= new CognitoUserPool({
    UserPoolId: CONFIG.cognitoUserPoolId!,
    ClientId: CONFIG.cognitoClientId!,
  });
  return pool;
}

export class AuthError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'AuthError';
  }
}

/** Map Cognito error codes to friendly, actionable copy. */
export function friendlyAuthError(err: unknown): AuthError {
  if (err instanceof AuthError) return err;
  const e = err as { code?: string; name?: string; message?: string } | null;
  const code = e?.code || e?.name || 'UnknownError';
  const messages: Record<string, string> = {
    UserNotConfirmedException: 'Your email is not verified yet. Enter the 6-digit code we sent you.',
    NotAuthorizedException: 'Email or password is incorrect. Please check and try again.',
    UserNotFoundException: 'No account found for this email. Create an account, or check the spelling.',
    UsernameExistsException: 'An account with this email already exists. Try signing in instead.',
    CodeMismatchException: 'That code is not correct. Check the latest email and try again.',
    ExpiredCodeException: 'That code has expired. Request a new code and try again.',
    LimitExceededException: 'Too many attempts. Please wait a few minutes and try again.',
    TooManyRequestsException: 'Too many attempts. Please wait a few minutes and try again.',
    TooManyFailedAttemptsException: 'Too many failed attempts. Please wait a while, or reset your password.',
    InvalidPasswordException: 'Password must be at least 8 characters with upper-case, lower-case and a number.',
    InvalidParameterException: 'Some details look invalid. Please check the form and try again.',
    PasswordResetRequiredException: 'You need to reset your password before signing in. Use “Forgot password”.',
    NetworkError: 'Could not reach the sign-in service. Check your connection and try again.',
  };
  return new AuthError(code, messages[code] ?? e?.message ?? 'Something went wrong. Please try again.');
}

/* ---------- form validation (inline, before any network call) ---------- */
export function validateEmail(email: string): string | null {
  if (!email.trim()) return 'Email is required.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return 'Enter a valid email address.';
  return null;
}
export function validatePassword(password: string): string | null {
  if (!password) return 'Password is required.';
  if (password.length < 8) return 'At least 8 characters.';
  if (!/[a-z]/.test(password)) return 'Add a lower-case letter.';
  if (!/[A-Z]/.test(password)) return 'Add an upper-case letter.';
  if (!/[0-9]/.test(password)) return 'Add a number.';
  return null;
}
export function validateConfirm(password: string, confirm: string): string | null {
  if (!confirm) return 'Re-enter your password.';
  if (password !== confirm) return 'Passwords do not match.';
  return null;
}
export function validateCode(code: string): string | null {
  if (!/^\d{6}$/.test(code.trim())) return 'Enter the 6-digit code from your email.';
  return null;
}

/* ---------- session helpers ---------- */
function userFromSession(session: CognitoUserSession, fallbackEmail?: string): AuthUser {
  const payload = session.getIdToken().decodePayload() as Record<string, unknown>;
  return {
    email: String(payload.email ?? fallbackEmail ?? ''),
    name: payload.name ? String(payload.name) : undefined,
    sub: payload.sub ? String(payload.sub) : undefined,
  };
}

function sessionFor(user: CognitoUser): Promise<CognitoUserSession> {
  return new Promise((resolve, reject) => {
    user.getSession((err: Error | null, session: CognitoUserSession | null) => {
      if (err || !session || !session.isValid()) {
        reject(friendlyAuthError(err ?? new AuthError('SessionExpired', 'Your session has expired. Please sign in again.')));
      } else resolve(session);
    });
  });
}

/** Restore a persisted session (refreshing via getSession). Null if none/expired. */
export async function restoreSession(): Promise<AuthUser | null> {
  if (!AUTH_CONFIGURED) return null;
  try {
    const user = getPool().getCurrentUser();
    if (!user) return null;
    const session = await sessionFor(user);
    return userFromSession(session, user.getUsername());
  } catch {
    return null;
  }
}

/** Current id token for Authorization: Bearer …, refreshing if needed. Throws AuthError('SessionExpired'). */
export async function getIdToken(): Promise<string> {
  const user = getPool().getCurrentUser();
  if (!user) throw new AuthError('SessionExpired', 'Your session has expired. Please sign in again.');
  const session = await sessionFor(user);
  return session.getIdToken().getJwtToken();
}

/* ---------- flows ---------- */
export function signUp(email: string, password: string, name?: string): Promise<{ needsConfirmation: boolean }> {
  return new Promise((resolve, reject) => {
    const attrs = [new CognitoUserAttribute({ Name: 'email', Value: email.trim() })];
    if (name?.trim()) attrs.push(new CognitoUserAttribute({ Name: 'name', Value: name.trim() }));
    getPool().signUp(email.trim(), password, attrs, [], (err, result) => {
      if (err) reject(friendlyAuthError(err));
      else resolve({ needsConfirmation: !result?.userConfirmed });
    });
  });
}

function cognitoUser(email: string): CognitoUser {
  return new CognitoUser({ Username: email.trim(), Pool: getPool() });
}

export function confirmSignUp(email: string, code: string): Promise<void> {
  return new Promise((resolve, reject) => {
    cognitoUser(email).confirmRegistration(code.trim(), true, (err) => {
      if (err) reject(friendlyAuthError(err)); else resolve();
    });
  });
}

export function resendCode(email: string): Promise<void> {
  return new Promise((resolve, reject) => {
    cognitoUser(email).resendConfirmationCode((err) => {
      if (err) reject(friendlyAuthError(err)); else resolve();
    });
  });
}

export function signIn(email: string, password: string): Promise<AuthUser> {
  return new Promise((resolve, reject) => {
    const user = cognitoUser(email);
    user.authenticateUser(
      new AuthenticationDetails({ Username: email.trim(), Password: password }),
      {
        onSuccess: (session) => resolve(userFromSession(session, email.trim())),
        onFailure: (err) => reject(friendlyAuthError(err)),
        newPasswordRequired: () => reject(new AuthError('PasswordResetRequiredException',
          'You need to set a new password. Use “Forgot password” to continue.')),
      },
    );
  });
}

export function forgotPassword(email: string): Promise<void> {
  return new Promise((resolve, reject) => {
    cognitoUser(email).forgotPassword({
      onSuccess: () => resolve(),
      onFailure: (err) => reject(friendlyAuthError(err)),
    });
  });
}

export function confirmForgotPassword(email: string, code: string, newPassword: string): Promise<void> {
  return new Promise((resolve, reject) => {
    cognitoUser(email).confirmPassword(code.trim(), newPassword, {
      onSuccess: () => resolve(),
      onFailure: (err) => reject(friendlyAuthError(err)),
    });
  });
}

export function signOut(): void {
  try { getPool().getCurrentUser()?.signOut(); } catch { /* not configured */ }
}
