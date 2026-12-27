'use client';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useMemo, useRef, useState, type FormEvent, type RefObject} from 'react';
import {messageOf} from '@/lib/client/api';
import {LIMITS, voiceLabel, type HistoryEntry, type ProjectView, type VersionView} from '@/lib/records';
import {estimateTimeline, lengthVerdict, secondsOf} from '@/lib/story/estimate';
import {Ago} from '../Ago';
import {ideaText, Suggestions} from './IdeaStep';
import {SceneCard} from './SceneCard';
import {useWorkspace} from './Workspace';

export function StoryboardStep() {
  const {view} = useWorkspace();
  const {active, pending, problem} = view;
  return (
    <main className="page">
      {pending && (
        <div role="status" className="banner working">
          <p><strong>{pending.origin === 'plan' ? 'Writing your storyboard.' : 'Working on your change.'}</strong> You can leave this page. It carries on without you.</p>
        </div>
      )}
      {!pending && problem && <ProblemCard problem={problem} hasStoryboard={Boolean(active)} />}
      {active ? <Review key={active.id} active={active} /> : !pending && !problem && (
        <section className="empty"><h1>No storyboard yet</h1><p>Enter a topic first.</p><Link className="button primary" href={`/projects/${view.id}/idea`}>Go to the idea</Link></section>
      )}
    </main>
  );
}

export function ProblemCard({problem, hasStoryboard}: {problem: NonNullable<ProjectView['problem']>; hasStoryboard: boolean}) {
  const {view, act, editProject} = useWorkspace();
  const router = useRouter();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const canRetry = problem.origin === 'plan' && (problem.code === 'unavailable' || problem.code === 'interrupted');
  return (
    <div role="alert" className={`banner ${['needs-focus', 'question', 'unsupported'].includes(problem.code) ? 'note' : 'bad'}`}>
      {problem.request && <p className="small">You asked: “{problem.request}”</p>}
      <p>{problem.message}{hasStoryboard && ' Your storyboard has not changed.'}</p>
      <Suggestions ideas={problem.ideas ?? []} onUse={(idea) => { editProject({idea: {topic: ideaText(idea)}}); router.push(`/projects/${view.id}/idea`); }} />
      {error && <p className="error-text">{error}</p>}
      {canRetry && <button type="button" className="secondary" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await act('/storyboard'); } catch (e) { setError(messageOf(e)); setBusy(false); }
      }}>Try again</button>}
      {!canRetry && !hasStoryboard && <Link className="button secondary" href={`/projects/${view.id}/idea`}>Change the idea</Link>}
    </div>
  );
}

/** Scene lengths on one scale, against the 60 to 90 seconds a video may run. */
function LengthStrip({active, seconds, total}: {active: VersionView; seconds: number[]; total: number}) {
  const scale = Math.max(100, total), verdict = lengthVerdict(total), at = (s: number) => `${(s / scale) * 100}%`;
  return (
    <section className="length" aria-label="Estimated length">
      <p><strong>About {Math.round(total)} seconds</strong> <span className="muted">Estimated from the words. The real voice will differ a little.</span></p>
      <div className="strip" aria-hidden="true">
        <div className="strip-goal" style={{left: at(60), width: at(30)}}><span>60</span><span>90 s</span></div>
        <div className="strip-scenes">{active.board.scenes.map((s, i) => <a key={s.id} href={`#scene-${s.id}`} tabIndex={-1} style={{width: at(seconds[i])}}>{i + 1}</a>)}</div>
      </div>
      {verdict.message && <p className={verdict.ok ? 'small' : 'error-text'}>{verdict.message}</p>}
    </section>
  );
}

function Review({active}: {active: VersionView}) {
  const {view, act, flush, current, invalid, narration} = useWorkspace();
  const router = useRouter();
  const [playing, setPlaying] = useState<string | null>(null);
  const [scope, setScope] = useState<string | null>(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const requestRef = useRef<HTMLTextAreaElement>(null);
  const {board} = active;
  const timeline = useMemo(() => estimateTimeline(board), [board]);
  const seconds = timeline.scenes.map((s) => secondsOf(s.frames)), total = secondsOf(timeline.frames);
  const approved = active.state === 'approved';
  const locked = approved || Boolean(view.pending);
  const broken = Object.keys(invalid).length > 0;
  const ideaMoved = (['topic', 'audience', 'notes'] as const).some((k) => view.idea[k] !== active.input[k]);
  const why = broken ? 'Fix the scene marked in red first.' : view.pending ? 'Wait for the change to finish first.' : !lengthVerdict(total).ok ? 'Bring the length into range first.'
    : view.job?.active ? `The video of version ${view.job.versionNumber} is still being made. You can approve this when it finishes.` : '';

  /** Saves first, then acts on exactly what was saved. */
  async function run(work: (saved: VersionView) => Promise<unknown>) {
    setBusy(true); setError('');
    try {
      if (await flush()) await work(current().active ?? active);
      else setError('Your last edit is not saved yet, so nothing else was changed.');
    } catch (e) { setError(messageOf(e)); }
    setBusy(false);
  }
  const approve = () => run(async (saved) => {
    await act('/storyboard/approve', {versionId: saved.id, rev: saved.rev});
    router.push(`/projects/${view.id}/video`);
  });

  return (
    <>
      {board.provenance.script === 'stand-in' && (
        <p className="banner note"><strong>Stand-in script.</strong> The AI writer is not connected yet, so this is {board.learningObjective.startsWith('Placeholder.') ? 'placeholder text, not a lesson about your topic' : 'a prepared sample, not written from your idea'}. You can edit it, approve it and make a video from it.</p>
      )}
      {active.notices.map((n) => <p key={n} className="banner note">{n}</p>)}
      {ideaMoved && !view.pending && <p className="banner note">Your idea has changed since this was written. <Link href={`/projects/${view.id}/idea`}>Write a new storyboard from it</Link></p>}

      <div className="review-head">
        <div>
          <h1>{board.title}</h1>
          <p>{board.learningObjective}</p>
          <p className="muted small">Audience: {board.audience}. Narrator: {voiceLabel(board.voice)}. Version {active.number}{active.summary && `. ${active.summary}`}</p>
        </div>
        <div className="approve">
          {approved ? (
            <>
              <p className="good-text"><strong>Approved</strong></p>
              <Link className="button primary" href={`/projects/${view.id}/video`}>Go to the video</Link>
              <button type="button" className="secondary" disabled={busy || Boolean(view.pending)} onClick={() => run(() => act('/storyboard/copy', {versionId: active.id}))}>Edit as a new version</button>
              {view.voice !== board.voice && <p className="small">You have since chosen {voiceLabel(view.voice)}. A new version will use it.</p>}
            </>
          ) : (
            <>
              <button type="button" className="primary" disabled={busy || Boolean(why)} aria-describedby={why ? 'why-not' : undefined} onClick={approve}>Approve and make video</button>
              {why && <p id="why-not" className="small">{why}</p>}
            </>
          )}
          {error && <p role="alert" className="error-text">{error}</p>}
        </div>
      </div>
      <LengthStrip active={active} seconds={seconds} total={total} />

      <div className="review">
        <div>
          <ol className="scenes">
            {board.scenes.map((scene, i) => (
              <SceneCard key={scene.id} index={i} timed={timeline.scenes[i]} seconds={seconds[i]} locked={locked}
                changed={active.changedScenes.includes(scene.id)} retimed={!approved && active.retimedScenes.includes(scene.id)}
                playing={playing === scene.id} onPlay={(on) => setPlaying(on ? scene.id : null)}
                onAsk={approved ? undefined : () => { setScope(scene.id); requestRef.current?.focus(); }} />
            ))}
          </ol>
          <details className="read">
            <summary>Read the whole script</summary>
            {board.scenes.map((s) => <p key={s.id}>{narration[s.id] ?? s.narration}</p>)}
          </details>
        </div>
        <aside className="side">
          {!approved && <Ask active={active} scope={scope} setScope={setScope} inputRef={requestRef} />}
          <History entries={view.history} activeId={active.id} busy={busy || Boolean(view.pending)}
            onUse={(id) => run(() => act('/storyboard/copy', {versionId: id}))} />
        </aside>
      </div>
    </>
  );
}

function Ask({active, scope, setScope, inputRef}: {active: VersionView; scope: string | null; setScope: (id: string | null) => void; inputRef: RefObject<HTMLTextAreaElement | null>}) {
  const {view, act, flush, current} = useWorkspace();
  const [text, setText] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true); setError('');
    try {
      if (!(await flush())) setError('Your last edit is not saved yet, so the request was not sent.');
      else {
        const now = current().active ?? active;
        await act('/storyboard/revise', {versionId: now.id, rev: now.rev, request: text, sceneId: scope});
        setText('');
      }
    } catch (e) { setError(messageOf(e)); }
    setBusy(false);
  }
  return (
    <form className="panel" onSubmit={send}>
      <h2>Ask for a change</h2>
      <label>Where
        <select value={scope ?? ''} onChange={(e) => setScope(e.target.value || null)}>
          <option value="">Whole storyboard</option>
          {active.board.scenes.map((s, i) => <option key={s.id} value={s.id}>Scene {i + 1}: {s.title}</option>)}
        </select>
      </label>
      <label>What should change?
        <textarea ref={inputRef} rows={3} maxLength={LIMITS.request} value={text} placeholder="Make the labels larger" onChange={(e) => setText(e.target.value)} />
      </label>
      {view.standInWriter && <p className="muted small">Until the AI writer is connected, only simple requests work: make the labels larger, pronounce SQL as sequel, or replace "this" with "that".</p>}
      {error && <p role="alert" className="error-text">{error}</p>}
      <button className="secondary" disabled={busy || Boolean(view.pending) || !text.trim()}>{view.pending ? 'Working…' : 'Make this change'}</button>
    </form>
  );
}

const ORIGIN = {plan: 'Written from your idea.', revision: '', copy: ''};
function History({entries, activeId, busy, onUse}: {entries: HistoryEntry[]; activeId: string; busy: boolean; onUse: (id: string) => void}) {
  return (
    <section className="panel">
      <h2>Versions</h2>
      <ol className="history">
        {entries.map((v) => (
          <li key={v.id} aria-current={v.id === activeId || undefined}>
            <p><strong>Version {v.number}</strong> <span className="muted small"><Ago iso={v.createdAt} /></span></p>
            {v.request && <p className="small">“{v.request}”</p>}
            <p className="muted small">{v.summary || ORIGIN[v.origin]}{v.approvedAt && ' Approved.'}</p>
            {v.id === activeId ? <p className="small">Showing now</p>
              : <button type="button" className="link" disabled={busy} aria-label={`Go back to version ${v.number}`} onClick={() => onUse(v.id)}>Go back to this</button>}
          </li>
        ))}
      </ol>
    </section>
  );
}
