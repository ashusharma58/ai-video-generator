'use client';
import {usePathname, useSearchParams} from 'next/navigation';
import {useEffect, useState} from 'react';
import {api, messageOf} from '@/lib/client/api';
import type {ConnectResult} from '@/lib/instagram/connection';
import type {InstagramView} from '@/lib/records';
import {Dialog} from './Dialog';

const RESULTS: Record<ConnectResult, string> = {
  connected: 'Instagram is connected.',
  cancelled: 'Instagram was not connected. Nothing has changed.',
  expired: 'That sign-in took too long, or was started in another browser or account. Start again from here.',
  permission: 'Instagram was not connected, because permission to post was left out. Connect again and allow both permissions.',
  personal: 'That is a personal account, and Instagram lets apps post only to professional ones. In the Instagram app, switch it to a Creator or Business account, which is free. Then connect again. You can download your video without it.',
  taken: 'That Instagram account is already connected to another person’s NamasteVideo account. Disconnect it there first, or connect a different one.',
  failed: 'Instagram did not complete the sign-in. Try again in a minute.',
};
/** Says how a visit to Instagram ended, once, on the page it came back to. */
export function ConnectNote() {
  const given = useSearchParams().get('instagram');
  const [result] = useState(given && Object.hasOwn(RESULTS, given) ? given as ConnectResult : null);
  useEffect(() => { if (given) window.history.replaceState(null, '', window.location.pathname); }, [given]);
  if (!result) return null;
  return <p role={result === 'connected' ? 'status' : 'alert'} className={`banner ${result === 'connected' ? 'good' : result === 'cancelled' ? 'note' : 'bad'}`}>{RESULTS[result]}</p>;
}

export function ConnectButton({label = 'Connect Instagram', main = false, before}: {label?: string; main?: boolean; before?: () => Promise<boolean>}) {
  const pathname = usePathname();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return (
    <>
      <button type="button" className={main ? 'primary' : 'secondary'} disabled={busy} onClick={async () => {
        setBusy(true); setError('');
        try {
          if (before && !await before()) { setBusy(false); return setError('Some text is not saved yet. Try again once it is.'); }
          window.location.assign((await api<{url: string}>('POST', '/api/instagram/connect', {returnTo: pathname})).url);
        } catch (e) { setError(messageOf(e)); setBusy(false); }
      }}>{busy ? 'Opening Instagram…' : label}</button>
      {error && <p role="alert" className="error-text">{error}</p>}
    </>
  );
}
export const PracticeNote = () => <p className="banner note"><strong>Practice mode.</strong> Posts go to a pretend Instagram on this computer. Nothing reaches the real one.</p>;

export function InstagramAccount({initial, waitingPosts}: {initial: InstagramView; waitingPosts: number}) {
  const [instagram, setInstagram] = useState(initial), [asking, setAsking] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const {account, unavailable, practice} = instagram;
  return (
    <section>
      <h2>Instagram</h2>
      <ConnectNote />
      {practice && <PracticeNote />}
      {unavailable && <p className="banner note">{unavailable} You can still make and download videos.</p>}
      {account ? <p>{account.needsReconnect ? <><strong>@{account.username}</strong> has to be connected again before anything can be posted.</> : <>Posts go to <strong>@{account.username}</strong>.</>}</p>
        : <p className="muted">Not connected. You need a Creator or Business account. You sign in on Instagram’s own page, and NamasteVideo never sees your password.</p>}
      <div className="actions">
        {!unavailable && <ConnectButton label={!account ? undefined : account.needsReconnect ? `Reconnect @${account.username}` : 'Connect a different account'} />}
        {account && <button type="button" className="secondary" onClick={() => setAsking(true)}>Disconnect</button>}
      </div>
      {asking && account && (
        <Dialog title={`Disconnect @${account.username}?`} onClose={() => setAsking(false)}>
          <p>{waitingPosts ? `${waitingPosts === 1 ? 'One post is' : `${waitingPosts} posts are`} waiting to go out. ${waitingPosts === 1 ? 'It stops' : 'They stop'} until you connect @${account.username} again.` : 'Nothing is waiting to go out.'} Posts already on Instagram stay there.</p>
          <p className="muted small">To withdraw the permission at Instagram too, open Settings there, then Website permissions, then Apps and websites.</p>
          {error && <p role="alert" className="error-text">{error}</p>}
          <div className="dialog-actions">
            <button type="button" className="secondary" autoFocus onClick={() => setAsking(false)}>Keep it</button>
            <button type="button" className="danger" disabled={busy} onClick={async () => {
              setBusy(true); setError('');
              try { setInstagram(await api<InstagramView>('POST', '/api/instagram/disconnect', {})); setAsking(false); } catch (e) { setError(messageOf(e)); }
              setBusy(false);
            }}>Disconnect</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
