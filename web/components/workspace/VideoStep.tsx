'use client';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useRef, useState, type RefObject} from 'react';
import {api, ApiError, messageOf} from '@/lib/client/api';
import {JOB_STAGES, videoFile, voiceLabel, type JobStage, type JobView, type VideoView, type Voice} from '@/lib/records';
import {Ago} from '../Ago';
import {VoiceChoice} from '../VoiceChoice';
import {FitLength, ProblemCard} from './StoryboardStep';
import {Talk} from './Talk';
import {WordFixes} from './WordFixes';
import {useWorkspace} from './Workspace';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function VideoStep() {
  const {view} = useWorkspace();
  const {job, videos, active, pending, problem} = view;
  const [chosen, setChosen] = useState<string | null>(null);
  const approved = view.history.find((v) => v.id === view.approvedVersionId);
  const shown = videos.find((v) => v.id === chosen) ?? videos[0];
  const storyboard = `/projects/${view.id}/storyboard`;
  if (!approved) {
    return <main className="page"><section className="empty"><h1>Approve a storyboard first</h1><p>Its video is made from exactly what you approve.</p><Link className="button primary" href={storyboard}>Go to the storyboard</Link></section></main>;
  }
  const draft = active && active.state === 'review-ready' ? active : null;
  const canAsk = Boolean(shown && !draft && shown.versionId === active?.id);
  const made = videos.some((v) => v.versionId === approved.id && !v.missing);
  return (
    <main className="page">
      {pending && <div role="status" className="banner working"><p><strong>Working on your change.</strong> You can leave this page. It carries on without you.</p></div>}
      {!pending && problem && !canAsk && <ProblemCard problem={problem} hasStoryboard />}
      {draft && !pending && (
        <div className="banner note">
          <p><strong>Version {draft.number} is waiting for your approval.</strong> {draft.summary} Its video is made once you approve it.</p>
          <Link className="button secondary" href={storyboard}>Review the storyboard</Link>
        </div>
      )}
      {job?.active ? <Progress job={job} hasVideo={Boolean(shown)} /> : !made && <MakeAgain job={job} version={approved} />}
      {shown && <Finished key={shown.id} video={shown} isNewest={shown === videos[0]} canAsk={canAsk} onChoose={setChosen} />}
    </main>
  );
}

const STAGE_TEXT: Record<JobStage, string> = {
  preparing: 'Preparing scenes', narration: 'Creating narration', timing: 'Timing visuals and captions', rendering: 'Rendering video', checking: 'Checking output',
};
const WAITING = {
  'no-worker': 'Your request is saved, but nothing is running to make it. It starts by itself when the video worker is running.',
  busy: 'Another video is being made first. Yours starts after it.',
  retry: 'Something went wrong for a moment. It will try again shortly.',
};

function Progress({job, hasVideo}: {job: JobView; hasVideo: boolean}) {
  const {act} = useWorkspace();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const cancelling = job.state === 'cancel-requested', now = job.waiting ? -1 : JOB_STAGES.indexOf(job.stage);
  return (
    <section className="making">
      <h1>{cancelling ? 'Cancelling' : job.waiting ? 'Waiting to start' : `Making the video of version ${job.versionNumber}`}</h1>
      <p>{job.waiting ? WAITING[job.waiting] : 'This takes a few minutes. You can leave this page, and it carries on without you.'}{hasVideo && ' Your last video stays below until the new one is ready.'}</p>
      <ol className="stages">
        {JOB_STAGES.map((stage, i) => (
          <li key={stage} className={i < now ? 'done' : i === now ? 'now' : ''} aria-current={i === now ? 'step' : undefined}>
            {STAGE_TEXT[stage]}{i < now && <span className="visually-hidden">, done</span>}
            {stage === 'rendering' && i === now && <span className="muted">{job.scenesDone} of {job.scenesTotal} scenes drawn</span>}
          </li>
        ))}
      </ol>
      <p role="status" className="visually-hidden">{job.waiting ? 'Waiting to start' : STAGE_TEXT[job.stage]}</p>
      {error && <p role="alert" className="error-text">{error}</p>}
      <button type="button" className="secondary" disabled={busy || cancelling} onClick={async () => {
        setBusy(true); setError('');
        try { await act('/video/cancel', {jobId: job.id}); } catch (e) { setError(messageOf(e)); }
        setBusy(false);
      }}>{cancelling ? 'Cancelling…' : 'Cancel'}</button>
      <p className="muted small">If you cancel, narration that has already been requested may still finish.</p>
    </section>
  );
}

function MakeAgain({job, version}: {job: JobView | null; version: {id: string; number: number}}) {
  const {view, act} = useWorkspace();
  const router = useRouter();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const current = view.active?.id === version.id ? view.active : null;
  const last = job?.versionId === version.id ? job : null, problem = last?.problem;
  const gone = view.videos.some((v) => v.versionId === version.id && v.missing);
  return (
    <section className="making">
      <h1>{problem ? 'The video was not made' : last ? 'Cancelled' : gone ? 'The video file is gone' : `Version ${version.number} is approved`}</h1>
      <p role={problem ? 'alert' : undefined}>{problem?.message ?? (last ? 'Finished parts are kept, so starting again is quicker.' : gone ? 'It can be made again from the storyboard you approved. Watch the new one before you use it.' : 'Its video has not been made yet.')}</p>
      {error && <p role="alert" className="error-text">{error}</p>}
      <div className="actions">
        {problem?.retry !== false && <button type="button" className="primary" disabled={busy || Boolean(view.pending)} onClick={async () => {
          setBusy(true); setError('');
          try { await act('/video', {versionId: version.id}); } catch (e) { setError(messageOf(e)); }
          setBusy(false);
        }}>{problem ? 'Try again' : 'Make the video'}</button>}
        {problem?.code === 'length' && problem.seconds && current && <FitLength active={current} seconds={problem.seconds} onAsked={() => router.push(`/projects/${view.id}/storyboard`)} />}
        <Link className="button secondary" href={`/projects/${view.id}/storyboard`}>Go to the storyboard</Link>
      </div>
      {problem?.code === 'voice-choice' && current && <ChangeNarrator open version={version.id} now={current.board.voice} />}
    </section>
  );
}

function Finished({video, isNewest, canAsk, onChoose}: {video: VideoView; isNewest: boolean; canAsk: boolean; onChoose: (id: string) => void}) {
  const {view} = useWorkspace();
  const player = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false), previewed = useRef(false);
  const standIns = [video.standInScript && 'script', video.standInVoice && 'voice'].filter(Boolean).join(' and ');
  const source = videoFile(view.id, video.id);
  return (
    <div className="finished">
      <div className="player">
        {video.missing ? <div className="frame cover-blank"><p>This file is no longer in storage.</p></div>
          // The captions are part of the picture. Starting just after zero makes phones show the first frame.
          : <video ref={player} src={`${source}#t=0.001`} controls playsInline preload="metadata" aria-label={`Video of version ${video.versionNumber}: ${view.title}`} onError={() => setFailed(true)}
            onPlay={() => {
              if (previewed.current) return;
              previewed.current = true;
              api('POST', `/api/projects/${view.id}/events`, {name: 'video.previewed', videoId: video.id}).catch(() => {});
            }} onLoadedData={() => setFailed(false)} />}
        {failed && <p role="alert" className="error-text">The video could not be loaded. Check your connection, then <button type="button" className="link" onClick={() => { setFailed(false); player.current?.load(); }}>try again</button>.</p>}
      </div>
      <div className="about">
        <h2 className="title">{isNewest ? 'Your video is ready' : `Video of version ${video.versionNumber}`}</h2>
        <p className="muted">{clock(video.seconds)} long. Version {video.versionNumber}. {voiceLabel(video.voice)}, AI-generated narration. {(video.bytes / 1e6).toFixed(1)} MB. Made <Ago iso={video.createdAt} />.</p>
        {standIns && <p className="banner note"><strong>Draft with a stand-in {standIns}.</strong> The video says so on screen too. Treat it as a test, not something to post.</p>}
        {!video.missing && <div className="actions"><ToPublish video={video} /><a className="button secondary" href={videoFile(view.id, video.id, true)}>Download MP4</a></div>}
        <details>
          <summary>Jump to a scene</summary>
          <ol className="jumps">{video.scenes.map((s, i) => (
            <li key={s.id}><button type="button" className="link" onClick={() => { if (player.current) { player.current.currentTime = s.start + 0.001; void player.current.play().catch(() => {}); } }}>{clock(s.start)}</button> {i + 1}. {s.title}</li>
          ))}</ol>
        </details>
        {canAsk && <AskForChange video={video} player={player} />}
        {canAsk && <FixWord />}
        {canAsk && <ChangeNarrator version={video.versionId} now={video.voice} />}
        {view.videos.length > 1 && (
          <section className="panel">
            <h2>All videos</h2>
            <ul className="history">{view.videos.map((v) => (
              <li key={v.id} aria-current={v.id === video.id || undefined}>
                <p><strong>Version {v.versionNumber}</strong> <span className="muted small">{clock(v.seconds)}, <Ago iso={v.createdAt} /></span></p>
                {v.id === video.id ? <p className="small">Showing now</p> : <button type="button" className="link" aria-label={`Show the video of version ${v.versionNumber}`} onClick={() => onChoose(v.id)}>Show this one</button>}
              </li>
            ))}</ul>
          </section>
        )}
      </div>
    </div>
  );
}

/** Approves this exact video, which is what allows it to be posted. */
function ToPublish({video}: {video: VideoView}) {
  const {view, act, flush} = useWorkspace(), router = useRouter();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return (
    <>
      <button type="button" className="primary" disabled={busy} onClick={async () => {
        setBusy(true); setError('');
        try {
          if (!await flush()) throw new ApiError(0, 'unsaved', 'Some text is not saved yet. Try again once it is.');
          if (view.publishing.approvedVideoId !== video.id) await act('/video/approve', {videoId: video.id});
          router.push(`/projects/${view.id}/publish`);
        } catch (e) { setError(messageOf(e)); setBusy(false); }
      }}>{view.publishing.approvedVideoId === video.id ? 'Continue to publish' : 'Approve and continue to publish'}</button>
      {error && <p role="alert" className="error-text">{error}</p>}
    </>
  );
}

function AskForChange({video, player}: {video: VideoView; player: RefObject<HTMLVideoElement | null>}) {
  const {view} = useWorkspace();
  const [scope, setScope] = useState<string | null>(null);
  const here = () => {
    const at = player.current?.currentTime ?? 0;
    setScope(video.scenes.findLast((s) => s.start <= at + 0.01)?.id ?? null);
  };
  return (
    <Talk fromVideo scenes={video.scenes} whole="Whole video" scope={scope} setScope={setScope} blocked={Boolean(view.pending || view.job?.active)}
      standInHint={'Until the AI writer is connected, only simple requests work: make the labels larger, spell Anjali as Anjalee in captions, or replace "this" with "that".'}>
      <button type="button" className="link" onClick={here}>Use the scene on screen now</button>
      <p className="muted small">Changes to pictures or caption spelling make a new video straight away. Changes to what is said come back to you as a storyboard to approve. This video stays either way.</p>
    </Talk>
  );
}

function FixWord() {
  const {view} = useWorkspace();
  const {scenes} = view.active!.board;
  const [id, setId] = useState(scenes[0].id), at = Math.max(0, scenes.findIndex((s) => s.id === id));
  return (
    <details className="panel fix">
      <summary>Fix a spelling or pronunciation</summary>
      <p className="muted small">A caption spelling makes a new video straight away. A pronunciation is recorded again, so it comes back to you to approve first.</p>
      <label>Scene
        <select value={scenes[at].id} onChange={(e) => setId(e.target.value)}>{scenes.map((s, i) => <option key={s.id} value={s.id}>Scene {i + 1}: {s.title}</option>)}</select>
      </label>
      <WordFixes key={scenes[at].id} scene={scenes[at]} disabled={Boolean(view.pending || view.job?.active)} />
    </details>
  );
}

/** The approved words stay, so another narrator needs no new storyboard approval. */
function ChangeNarrator({version, now, open}: {version: string; now: Voice; open?: boolean}) {
  const {view, act, flush} = useWorkspace();
  const [voice, setVoice] = useState(view.voice), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const blocked = Boolean(view.pending || view.job?.active);
  return (
    <details className="panel fix" open={open}>
      <summary>Change the narrator</summary>
      <VoiceChoice value={voice} onChange={setVoice} disabled={blocked || busy} />
      <p className="muted small">All narration is recorded again, and the captions and movements are timed to it. The words stay as you approved them. Videos you already have stay too.</p>
      {error && <p role="alert" className="error-text">{error}</p>}
      <button type="button" className="secondary" disabled={blocked || busy || voice === now} onClick={async () => {
        setBusy(true); setError('');
        try {
          if (await flush()) await act('/video/voice', {versionId: version, voice});
          else setError('Your last edit is not saved yet, so nothing else was changed.');
        } catch (e) { setError(messageOf(e)); }
        setBusy(false);
      }}>{voice === now ? 'This is the narrator now' : `Make it with ${voiceLabel(voice)}`}</button>
    </details>
  );
}
