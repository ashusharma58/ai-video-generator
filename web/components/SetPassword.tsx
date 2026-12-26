'use client';
import {useState, type FormEvent} from 'react';
import {authClient} from '@/lib/client/auth';

const EXPIRED = 'This link has expired or was already used. Ask the person who runs NamasteVideo for a new one.';
export function SetPassword({token}: {token: string}) {
  const [error, setError] = useState(token ? '' : EXPIRED), [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget), newPassword = String(form.get('password'));
    if (newPassword !== form.get('again')) return setError('The two passwords are different.');
    setBusy(true); setError('');
    const {error: failure} = await authClient.resetPassword({newPassword, token}).catch(() => ({error: {code: 'NETWORK', message: ''}}));
    if (!failure) return window.location.assign('/sign-in?password=saved');
    setBusy(false);
    setError(failure.code === 'INVALID_TOKEN' ? EXPIRED : failure.code === 'NETWORK' ? 'You seem to be offline. Try again.' : failure.message || 'That did not work. Try again.');
  }
  return (
    <main className="gate">
      <p className="wordmark">NamasteVideo<span>.ai</span></p>
      <h1>Choose a password</h1>
      <form onSubmit={submit}>
        <label>New password<input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} required aria-describedby="rule" /></label>
        <p id="rule" className="muted small">At least 10 characters.</p>
        <label>Same password again<input name="again" type="password" autoComplete="new-password" required /></label>
        {error && <p role="alert" className="error-text">{error}</p>}
        <button className="primary" disabled={busy || !token}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </main>
  );
}
