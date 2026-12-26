'use client';
import Link from 'next/link';
import {useWorkspace} from './Workspace';

export function VideoStep() {
  const {view} = useWorkspace();
  const approved = view.history.find((v) => v.id === view.approvedVersionId);
  const newer = approved && view.active && view.active.id !== approved.id;
  return (
    <main className="page">
      <section className="empty">
        <h1>{approved ? `Version ${approved.number} is approved` : 'Approve a storyboard first'}</h1>
        {approved && <p>It is locked exactly as you approved it. Making the video from here is the next part of the app to be built, so nothing is running and there is nothing to wait for.</p>}
        {newer && <p>You also have version {view.active!.number}, which is not approved yet.</p>}
        <Link className="button secondary" href={`/projects/${view.id}/storyboard`}>Back to the storyboard</Link>
      </section>
    </main>
  );
}
