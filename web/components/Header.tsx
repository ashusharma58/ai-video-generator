'use client';
import Link from 'next/link';
import {useState, type ReactNode} from 'react';
import {signOut} from '@/lib/client/auth';

export function Header({name, children, beforeSignOut}: {name: string; children?: ReactNode; beforeSignOut?: () => Promise<boolean>}) {
  const [failed, setFailed] = useState('');
  async function leave() {
    // Signing out clears unsaved text from this device, so it has to be saved first.
    if (beforeSignOut && !(await beforeSignOut())) return setFailed('Some text is not saved yet, so you are still signed in.');
    if (!(await signOut())) setFailed('Sign-out failed. Try again.');
  }
  return (
    <header className="header">
      <Link href="/" className="wordmark" aria-label="NamasteVideo.ai, all videos">NamasteVideo<span>.ai</span></Link>
      <div className="header-main">{children}</div>
      <nav aria-label="Account" className="header-nav">
        <Link href="/account">{name}</Link>
        <button type="button" className="link" onClick={leave}>Sign out</button>
        {failed && <span role="alert" className="error-text">{failed}</span>}
      </nav>
    </header>
  );
}
