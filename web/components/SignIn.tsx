'use client';
import {useState, type FormEvent} from 'react';
import {authClient} from '@/lib/client/auth';

export function SignIn({returnTo, passwordSaved}: {returnTo: string; passwordSaved: boolean}) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError('');
    const {error: failure} = await authClient.signIn.email({email: String(form.get('email')).trim(), password: String(form.get('password'))})
      .catch(() => ({error: {status: 0, code: '', message: ''}}));
    if (!failure) return window.location.assign(returnTo);
    setBusy(false);
    setError(failure.status === 429 ? 'Too many attempts. Wait a minute, then try again.'
      : failure.status === 401 || failure.status === 400 ? 'That email and password don’t match. Check both and try again.'
      : failure.code === 'NOT_APPROVED' ? 'This account no longer has access. Ask the person who runs NamasteVideo.'
      : 'Sign-in is not working right now. Try again in a minute.');
  }
  return (
    <main className="gate">
      <p className="wordmark">NamasteVideo<span>.ai</span></p>
      <h1>Sign in</h1>
      {passwordSaved && <p role="status" className="banner good">Your password is saved. Sign in with it now.</p>}
      <form onSubmit={submit}>
        <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p role="alert" className="error-text">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p className="muted small">Forgot your password, or need an account? Ask the person who runs NamasteVideo for a new link.</p>
    </main>
  );
}
