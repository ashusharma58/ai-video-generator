'use client';
import Link from 'next/link';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {CAPTION, captionProblem} from '@/lib/caption';
import {messageOf} from '@/lib/client/api';
import {keep, kept, unsavedKey} from '@/lib/client/unsaved';
import {coverSeconds} from '@/lib/cover';
import {allZones, browserZone, DEFAULT_ZONE, describeTime, instantsOf, offsetName, wallClock} from '@/lib/local-time';
import {videoFile, type PostView, type VideoView} from '@/lib/records';
import {Ago} from '../Ago';
import {ConnectButton, ConnectNote, PracticeNote} from '../Instagram';
import {useWorkspace} from './Workspace';

export function PublishStep() {
  const {view} = useWorkspace(), {publishing, videos} = view;
  const live = publishing.posts.find((p) => p.live) ?? null, past = publishing.posts.filter((p) => p.state === 'published');
  const approved = videos.find((v) => v.id === publishing.approvedVideoId && !v.missing) ?? null;
  /** The waiting post being changed, and the video it should have. */
  const [changing, setChanging] = useState<{post: PostView; video: VideoView} | null>(null);
  const [again, setAgain] = useState(false);
  const [cover, setCover] = useState<string | null>(null);
  const editing = changing && live?.id === changing.post.id && (live.state === 'scheduled' || live.state === 'attention') ? {...changing, post: live} : null;
  const lastPosted = past[0], fresh = approved && !past.some((p) => p.videoId === approved.id);
  const shown = editing?.video ?? videos.find((v) => v.id === (live ?? (fresh || again || !lastPosted ? null : lastPosted))?.videoId) ?? approved;
  const coverScene = (editing || !live ? cover : null) ?? live?.coverScene ?? (shown === approved && !again && !fresh ? lastPosted?.coverScene : null) ?? shown?.scenes[0]?.id ?? '';
  if (!live && !approved && !past.length) {
    return <main className="page"><section className="empty"><h1>Approve a video first</h1><p>Watch the finished video, then continue from there. Only a video you have approved can be posted.</p><Link className="button primary" href={`/projects/${view.id}/video`}>Go to the video</Link></section></main>;
  }
  const newest = videos[0], unseen = newest && !newest.approved && !newest.missing && newest.id !== shown?.id;
  const close = () => { setChanging(null); setAgain(false); setCover(null); };
  return (
    <main className="page">
      {/* Starts afresh, and so goes away, once there is a post to talk about. */}
      <ConnectNote key={live?.id ?? past.length} />
      {publishing.instagram.practice && <PracticeNote />}
      {unseen && (
        <div className="banner note">
          <p><strong>A newer video, version {newest.versionNumber}, is ready.</strong> Watch and approve it if you want to post that one.</p>
          <Link className="button secondary" href={`/projects/${view.id}/video`}>Watch it</Link>
        </div>
      )}
      <div className="finished">
        <Cover video={shown ?? null} sceneId={coverScene} />
        <div className="about">
          {editing ? <Composer key={`${editing.post.id}:${editing.video.id}`} video={editing.video} post={editing.post} cover={coverScene} onCover={setCover} onDone={close} />
            : live ? <Live post={live} newer={approved && approved.id !== live.videoId ? approved : null} onChange={(video) => { setCover(null); setChanging({post: live, video}); }} />
            : approved && (fresh || again) ? <Composer key={approved.id} video={approved} post={null} cover={coverScene} onCover={setCover} onDone={close} />
            : <Posted post={lastPosted} canRepeat={Boolean(approved)} onAgain={() => setAgain(true)} />}
          {shown && !shown.missing && <a className="button secondary" href={videoFile(view.id, shown.id, true)}>Download MP4</a>}
          {past.length > (live || fresh || again ? 0 : 1) && (
            <section className="panel">
              <h2>Posted before</h2>
              <ul className="history">{past.slice(live || fresh || again ? 0 : 1).map((p) => <li key={p.id}><p>Version {p.versionNumber} to @{p.username}, <Ago iso={p.publishedAt!} />{p.practice && ' (practice)'}</p><OnInstagram post={p} /></li>)}</ul>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}

/** The video, resting on the picture that people will see before they press play. */
function Cover({video, sceneId}: {video: VideoView | null; sceneId: string}) {
  const {view} = useWorkspace(), player = useRef<HTMLVideoElement>(null);
  const at = video && !video.missing ? coverSeconds(video, sceneId) ?? 0.001 : 0;
  // The address keeps its first moment, so that choosing another cover moves the video instead of loading it again.
  const [first, setFirst] = useState({id: video?.id, at});
  if (first.id !== video?.id) setFirst({id: video?.id, at});
  useEffect(() => { const v = player.current; if (v?.readyState) { v.pause(); v.currentTime = at; } }, [at]);
  if (!video || video.missing) return <div className="player"><div className="frame cover-blank"><p>This file is no longer in storage.</p></div></div>;
  return (
    <div className="player">
      <video key={video.id} ref={player} src={`${videoFile(view.id, video.id)}#t=${first.at}`} controls playsInline preload="metadata" aria-label={`Video of version ${video.versionNumber}: ${view.title}`} />
      <p className="muted small">Version {video.versionNumber}, resting on its cover.</p>
    </div>
  );
}

const OnInstagram = ({post}: {post: PostView}) => (post.permalink || (post.username && !post.practice)
  ? <a className="link" href={post.permalink ?? `https://www.instagram.com/${encodeURIComponent(post.username)}/`} target="_blank" rel="noreferrer">{post.permalink ? 'See the post' : `Open @${post.username}`}</a> : null);

function Posted({post, canRepeat, onAgain}: {post: PostView; canRepeat: boolean; onAgain: () => void}) {
  return (
    <>
      <h1 className="title">Posted to @{post.username}</h1>
      <p className="muted">Version {post.versionNumber}, <Ago iso={post.publishedAt!} />.{post.practice && ' This was practice.'}</p>
      {post.captionMissing && <p role="alert" className="banner bad">Instagram published the video but left out your caption. Add it there by editing the post. Posting again would make a second post.</p>}
      <OnInstagram post={post} />
      {post.caption && <details><summary>Caption</summary><p className="posted-caption">{post.caption}</p></details>}
      {canRepeat && <button type="button" className="link" onClick={onAgain}>Post this video again</button>}
    </>
  );
}

function Live({post, newer, onChange}: {post: PostView; newer: VideoView | null; onChange: (video: VideoView) => void}) {
  const {view, act, flush} = useWorkspace(), {senderRunning, instagram} = view.publishing;
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const own = view.videos.find((v) => v.id === post.videoId && !v.missing) ?? null, due = new Date(post.dueAt);
  const send = async (body: object) => {
    setBusy(true); setError('');
    try { await act(`/posts/${post.id}`, body); } catch (e) { setError(messageOf(e)); }
    setBusy(false);
  };
  const time = post.timezone && describeTime(due, post.timezone);
  const heading = {
    scheduled: post.problem ? 'This post is paused' : 'Scheduled', preparing: 'Sending the video to Instagram', publishing: 'Publishing', unknown: 'Checking whether it was posted', attention: 'This was not posted', published: 'Posted', cancelled: 'Cancelled',
  }[post.state];
  const reconnect = !instagram.unavailable && post.problem && ['disconnected', 'reconnect', 'other-account'].includes(post.problem.code) && (!instagram.account || instagram.account.needsReconnect || instagram.account.id !== post.accountId);
  const waiting = post.state === 'scheduled' || post.state === 'attention', editable = waiting && !instagram.unavailable && instagram.account && !instagram.account.needsReconnect;
  return (
    <>
      <h1 className="title">{heading}</h1>
      {post.state === 'scheduled' && <p><strong>{time}</strong></p>}
      {post.state === 'attention' && time && <p className="muted">It was set for {time}.</p>}
      <p>Version {post.versionNumber} to <strong>@{post.username}</strong>{post.practice && ' (practice)'}.{post.state === 'scheduled' && !post.problem && ' Instagram can take a few minutes to show it after that time.'}</p>
      {post.state === 'preparing' && <p>This usually takes a minute or two. You can leave this page.</p>}
      {post.state === 'unknown' && <p>Instagram did not answer when the video was published, so it may or may not be there. Do not post it by hand yet. NamasteVideo keeps asking Instagram, and will not send it twice.</p>}
      {post.problem && post.state !== 'preparing' && <p role="alert" className="banner bad">{post.problem.message}</p>}
      {!senderRunning && post.state !== 'attention' && <p role="alert" className="banner note">Nothing is running that can send posts. This one goes out only if the worker is running at its time.</p>}
      <p role="status" className="visually-hidden">{heading}</p>
      {newer && waiting && (
        <div className="banner note">
          <p><strong>You have approved version {newer.versionNumber} since.</strong> This post still has version {post.versionNumber}, and that does not change by itself.</p>
          {editable && <button type="button" className="secondary" onClick={() => onChange(newer)}>Replace it with version {newer.versionNumber}</button>}
        </div>
      )}
      {error && <p role="alert" className="error-text">{error}</p>}
      <div className="actions">
        {reconnect && <ConnectButton main label={`${instagram.account && !instagram.account.needsReconnect ? 'Connect' : 'Reconnect'} @${post.username}`} before={flush} />}
        {editable && own && <button type="button" className={post.state === 'attention' && !reconnect ? 'primary' : 'secondary'} onClick={() => onChange(own)}>
          {instagram.account!.id !== post.accountId ? `Post to @${instagram.account!.username} instead` : post.state === 'attention' ? 'Post now or choose a new time' : 'Change caption, cover or time'}</button>}
        {post.state === 'unknown' && <>
          <button type="button" className="secondary" disabled={busy} onClick={() => send({action: 'recheck'})}>Ask Instagram again now</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => send({action: 'settle', posted: true})}>I can see it on Instagram</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => send({action: 'settle', posted: false})}>I looked, and it is not there</button>
        </>}
        {(waiting || post.state === 'preparing') && <button type="button" className="secondary" disabled={busy} onClick={() => send({action: 'cancel'})}>Cancel this post</button>}
      </div>
      {post.caption && <details><summary>Caption</summary><p className="posted-caption">{post.caption}</p></details>}
    </>
  );
}

type Form = {video: VideoView; post: PostView | null; cover: string; onCover: (sceneId: string) => void; onDone: () => void};
function Composer({video, post, cover, onCover, onDone}: Form) {
  const {view, userId, act, flush, refresh} = useWorkspace(), {instagram, suggestedCaption, timezone, posts} = view.publishing;
  const {account} = instagram, draftKey = unsavedKey(userId, `${view.id}:caption`);
  const [caption, setCaption] = useState(post?.caption ?? suggestedCaption);
  const [later, setLater] = useState(Boolean(post?.timezone && post.state === 'scheduled'));
  const [zone, setZone] = useState(post?.timezone ?? timezone ?? DEFAULT_ZONE), [zones, setZones] = useState([zone]);
  const [local, setLocal] = useState(''), [pick, setPick] = useState<'first' | 'second' | null>(null);
  const [agreed, setAgreed] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  // One id for one decision, so that pressing twice, or trying again after a lost connection, cannot make two posts.
  const requestId = useRef('');

  // The clock, the timezone and unsaved text belong to this device, so they are read after the page has loaded.
  useEffect(() => {
    requestId.current = crypto.randomUUID();
    const mine = post?.timezone ?? timezone ?? browserZone(), old = post?.state === 'scheduled' ? new Date(post.dueAt) : null;
    setZone(mine); setZones([...new Set([mine, ...allZones()])].sort());
    setLocal(old ? wallClock(old, mine) : `${wallClock(new Date(Date.now() + 86_400_000), mine).slice(0, 10)}T18:30`);
    const draft = post ? null : kept<string>(draftKey);
    if (draft?.base === video.id) setCaption(draft.patch);
  // Only when the form opens. What is typed afterwards stays.
  }, []);

  const instants = later && local ? instantsOf(local, zone) : [], twice = instants.length > 1;
  const at = instants.length ? (pick === 'second' ? instants.at(-1)! : instants[0]) : null;
  const wrong = captionProblem(caption);
  const agreedBefore = post?.videoId === video.id && post.accountId === account?.id;
  const repeated = account && !agreedBefore && posts.some((p) => p.state === 'published' && p.videoId === video.id && p.accountId === account.id);
  const standIns = [video.standInScript && 'script', video.standInVoice && 'voice'].filter(Boolean).join(' and ');
  const usable = account && !account.needsReconnect && !instagram.unavailable;

  function write(text: string) {
    setCaption(text);
    if (!post) keep(draftKey, {patch: text, base: video.id});
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!account) return;
    setBusy(true); setError('');
    const ask = {videoId: video.id, accountId: account.id, caption, coverScene: cover, when: later ? {local, timezone: zone, pick: twice ? pick : null} : null, again: agreed};
    try {
      if (!await flush()) { setBusy(false); return setError('Some text is not saved yet. Try again once it is.'); }
      if (post) await act(`/posts/${post.id}`, {action: 'change', rev: post.rev, ...ask});
      else await act('/posts', {requestId: requestId.current, ...ask});
      keep(draftKey, null);
      onDone();
    } catch (e) { setError(messageOf(e)); setBusy(false); void refresh(); }
  }

  return (
    <>
      <h1 className="title">{post ? 'Change this post' : 'Post to Instagram'}</h1>
      {instagram.unavailable ? <p className="banner note">{instagram.unavailable} You can download the video and post it yourself.</p>
        : !account ? <div className="panel"><p>Connect a Creator or Business account to post from here. You sign in on Instagram’s own page and come straight back. You can also just download the video.</p><ConnectButton main before={flush} /></div>
        : account.needsReconnect ? <div className="panel"><p>Instagram needs you to sign in to <strong>@{account.username}</strong> again.</p><ConnectButton main label={`Reconnect @${account.username}`} before={flush} /></div>
        : <p className="destination"><span>Posting to <strong>@{account.username}</strong></span><Link href="/account" className="link small" onClick={flush}>Use a different account</Link></p>}
      {standIns && <p className="banner note"><strong>This video has a stand-in {standIns}</strong> and says so on screen. Post it only as a test.</p>}
      <form onSubmit={submit}>
        <label>Caption <span className="optional">(optional)</span>
          <textarea className="caption" value={caption} aria-invalid={Boolean(wrong)} aria-describedby="caption-note" onChange={(e) => write(e.target.value)} />
        </label>
        <p id="caption-note" className={wrong ? 'error-text' : 'muted small'}>{wrong ?? `${caption.length.toLocaleString('en-IN')} of ${CAPTION.characters.toLocaleString('en-IN')} characters`}</p>
        <label>Cover picture
          <select value={cover} onChange={(e) => onCover(e.target.value)}>{video.scenes.map((s, i) => <option key={s.id} value={s.id}>Scene {i + 1}: {s.title}</option>)}</select>
        </label>
        <fieldset className="when">
          <legend>When</legend>
          <label className="choice"><input type="radio" name="when" checked={!later} onChange={() => setLater(false)} />Now</label>
          <label className="choice"><input type="radio" name="when" checked={later} onChange={() => setLater(true)} />At a time I choose</label>
          {later && (
            <>
              <div className="time">
                <label>Date and time<input type="datetime-local" required value={local} onChange={(e) => { setLocal(e.target.value); setPick(null); }} /></label>
                <label>Timezone<select value={zone} onChange={(e) => { setZone(e.target.value); setPick(null); }}>{zones.map((z) => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}</select></label>
              </div>
              {twice && <label>Clocks go back that day, so this time comes twice. Which one?
                <select required value={pick ?? ''} onChange={(e) => setPick((e.target.value || null) as typeof pick)}>
                  <option value="">Choose one</option><option value="first">The first ({offsetName(instants[0], zone)})</option><option value="second">The second ({offsetName(instants.at(-1)!, zone)})</option>
                </select></label>}
              {local && !instants.length ? <p role="alert" className="error-text">Clocks skip that time on that day. Choose a different time.</p>
                : at && <p className="muted small">Goes out on {describeTime(at, zone)}. Instagram can take a few minutes to show it.</p>}
            </>
          )}
        </fieldset>
        {repeated && <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />This video is already on @{account!.username}. Post it a second time.</label>}
        <p className="muted small">Instagram shows its AI label on the post, because the narration is AI-generated.</p>
        {error && <p role="alert" className="error-text">{error}</p>}
        <div className="actions">
          <button className="primary" disabled={busy || !usable || Boolean(wrong) || Boolean(repeated && !agreed) || (later && (!at || (twice && !pick)))}>
            {busy ? 'Saving…' : later ? (post ? 'Save the new schedule' : 'Schedule') : `Post now${account ? ` to @${account.username}` : ''}`}</button>
          {(post || repeated) && <button type="button" className="secondary" onClick={onDone}>Go back</button>}
        </div>
      </form>
    </>
  );
}
