'use client';
import {useState, type FormEvent} from 'react';
import {api, messageOf} from '@/lib/client/api';
import {authClient} from '@/lib/client/auth';
import type {InstagramView, Voice} from '@/lib/records';
import {InstagramAccount} from './Instagram';
import {VoiceChoice} from './VoiceChoice';

type Note = {ok: boolean; text: string} | null;
const Result = ({note}: {note: Note}) => note && <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'good-text' : 'error-text'}>{note.text}</p>;

export function Account({email, voice: initial, instagram, waitingPosts}: {email: string; voice: Voice; instagram: InstagramView; waitingPosts: number}) {
  const [voice, setVoice] = useState(initial), [voiceNote, setVoiceNote] = useState<Note>(null), [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  async function choose(next: Voice) {
    const before = voice;
    setVoice(next);
    try { await api('PUT', '/api/preferences', {voice: next}); setVoiceNote({ok: true, text: 'Saved. New videos will start with this narrator.'}); }
    catch (e) { setVoice(before); setVoiceNote({ok: false, text: messageOf(e)}); }
  }
  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, data = new FormData(form);
    setBusy(true); setNote(null);
    const {error} = await authClient.changePassword({currentPassword: String(data.get('current')), newPassword: String(data.get('next')), revokeOtherSessions: true})
      .catch(() => ({error: {code: '', message: 'You seem to be offline. Try again.'}}));
    setBusy(false);
    if (!error) form.reset();
    setNote(!error ? {ok: true, text: 'Password changed. Other devices were signed out.'}
      : {ok: false, text: error.code === 'INVALID_PASSWORD' ? 'The current password is not right.' : error.message || 'That did not work. Try again.'});
  }
  return (
    <main className="page narrow">
      <h1>Account</h1>
      <p className="muted">Signed in as {email}</p>
      <section><h2>New videos</h2><VoiceChoice value={voice} onChange={choose} /><Result note={voiceNote} /></section>
      <InstagramAccount initial={instagram} waitingPosts={waitingPosts} />
      <section>
        <h2>Password</h2>
        <form onSubmit={change}>
          <label>Current password<input name="current" type="password" autoComplete="current-password" required /></label>
          <label>New password<input name="next" type="password" autoComplete="new-password" minLength={10} maxLength={128} required /></label>
          <Result note={note} />
          <button className="secondary" disabled={busy}>Change password</button>
        </form>
      </section>
    </main>
  );
}
