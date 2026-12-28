'use client';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useMemo, useRef, useState, type FormEvent} from 'react';
import {api, messageOf} from '@/lib/client/api';
import type {FilterName} from '@/lib/projects';
import {describeTime} from '@/lib/local-time';
import {LIMITS, videoFile, type ProjectCard, type Stage} from '@/lib/records';
import {estimateTimeline} from '@/lib/story/estimate';
import {Ago} from './Ago';
import {Dialog} from './Dialog';
import {ScenePreview} from './ScenePreview';

type Page = {cards: ProjectCard[]; next: string | null};
const FILTERS: {id: FilterName; label: string; empty: string}[] = [
  {id: 'all', label: 'All', empty: ''},
  {id: 'drafts', label: 'Drafts', empty: 'No drafts right now.'},
  {id: 'making', label: 'Being made', empty: 'No video is being made right now.'},
  {id: 'ready', label: 'Ready', empty: 'No finished videos yet. Approve a storyboard and its video appears here.'},
  {id: 'scheduled', label: 'Scheduled', empty: 'No posts are waiting to go out.'},
  {id: 'published', label: 'Published', empty: 'Nothing has been posted to Instagram yet.'},
  {id: 'attention', label: 'Needs attention', empty: 'Nothing needs your attention.'},
];
const STAGES: Record<Stage, string> = {
  idea: 'Idea', writing: 'Writing storyboard', review: 'Storyboard to review', approved: 'Storyboard approved', making: 'Making video', ready: 'Video ready', attention: 'Needs attention',
};
const EXAMPLE = 'What happens when you pay by UPI?';

function PostLine({post}: {post: NonNullable<ProjectCard['post']>}) {
  const when = post.dueAt && post.timezone ? describeTime(new Date(post.dueAt), post.timezone) : null;
  const text = post.posting === 'attention' ? 'Instagram post needs attention' : post.posting === 'published' ? `Posted to @${post.username}` : post.posting === 'posting' ? 'Posting to Instagram' : `Scheduled for ${when}`;
  return <p className={`small post-${post.posting}`}>{text}{post.practice && ' (practice)'}</p>;
}

function Cover({card}: {card: ProjectCard}) {
  const timed = useMemo(() => card.cover && estimateTimeline(card.cover).scenes[0], [card.cover]);
  if (timed) return <ScenePreview timed={timed} label={`Opening scene of ${card.title}`} />;
  return <div className="frame cover-blank"><p>{card.topic || 'No topic yet'}</p></div>;
}

export function Dashboard({initial}: {initial: Page}) {
  const router = useRouter();
  const [page, setPage] = useState(initial);
  const [filter, setFilter] = useState<FilterName>('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState<ProjectCard | null>(null);
  const [deleting, setDeleting] = useState<ProjectCard | null>(null);
  const asked = useRef(0);

  async function load(next: FilterName, cursor?: string) {
    const turn = ++asked.current;
    setError('');
    try {
      const found = await api<Page>('GET', `/api/projects?filter=${next}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      // Ignore a slow answer to a filter that is no longer selected.
      if (turn === asked.current) setPage((now) => (cursor ? {cards: [...now.cards, ...found.cards], next: found.next} : found));
    } catch (e) { if (turn === asked.current) setError(messageOf(e)); }
  }
  async function create(topic?: string) {
    setBusy(true); setError('');
    try {
      const {id} = await api<{id: string}>('POST', '/api/projects');
      if (topic) await api('PATCH', `/api/projects/${id}`, {rev: 0, idea: {topic}});
      router.push(`/projects/${id}/idea`);
    } catch (e) { setError(messageOf(e)); setBusy(false); }
  }

  const untouched = filter === 'all' && !page.cards.length;
  return (
    <main className="page">
      <div className="page-head">
        <h1>Your videos</h1>
        <button type="button" className="primary" disabled={busy} onClick={() => create()}>{busy ? 'Creating…' : 'Create video'}</button>
      </div>
      {error && <p role="alert" className="banner bad">{error}</p>}
      {untouched ? (
        <section className="empty">
          <h2>Start with something you like to explain</h2>
          <p>Write a topic, and it becomes a storyboard you can edit. For example:</p>
          <button type="button" className="example" disabled={busy} onClick={() => create(EXAMPLE)}>{EXAMPLE}</button>
        </section>
      ) : (
        <>
          <div className="filters" role="group" aria-label="Show">
            {FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => { setFilter(f.id); void load(f.id); }}>{f.label}</button>)}
          </div>
          {!page.cards.length && <p className="muted">{FILTERS.find((f) => f.id === filter)!.empty}</p>}
          <ul className="cards">
            {page.cards.map((card) => (
              <li key={card.id} className="card">
                <Link href={`/projects/${card.id}`} prefetch={false}>
                  <Cover card={card} />
                  <h2>{card.title}</h2>
                </Link>
                <p className={`stage stage-${card.stage}`}>{STAGES[card.stage]}</p>
                {card.post && <PostLine post={card.post} />}
                <p className="muted small"><Ago iso={card.updatedAt} /></p>
                <div className="card-actions">
                  {card.videoId && <a className="link" href={videoFile(card.id, card.videoId, true)} aria-label={`Download ${card.title}`}>Download</a>}
                  <button type="button" className="link" aria-label={`Rename ${card.title}`} onClick={() => setRenaming(card)}>Rename</button>
                  <button type="button" className="link" aria-label={`Delete ${card.title}`} onClick={() => setDeleting(card)}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
          {page.next && <button type="button" className="secondary" onClick={() => load(filter, page.next!)}>Show more</button>}
        </>
      )}
      {renaming && <Rename card={renaming} onClose={() => setRenaming(null)} onDone={() => { setRenaming(null); void load(filter); }} />}
      {deleting && <Delete card={deleting} onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); void load(filter); }} />}
    </main>
  );
}

type Action = {card: ProjectCard; onClose: () => void; onDone: () => void};

function Rename({card, onClose, onDone}: Action) {
  const [title, setTitle] = useState(card.title), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const {rev} = await api<{rev: number}>('GET', `/api/projects/${card.id}`);
      await api('PATCH', `/api/projects/${card.id}`, {rev, title});
      onDone();
    } catch (e) { setError(messageOf(e)); setBusy(false); }
  }
  return (
    <Dialog title="Rename video" onClose={onClose}>
      <form onSubmit={submit}>
        <label>Name<input value={title} maxLength={LIMITS.title} required autoFocus onChange={(e) => setTitle(e.target.value)} /></label>
        {error && <p role="alert" className="error-text">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy || !title.trim()}>Rename</button>
        </div>
      </form>
    </Dialog>
  );
}

function Delete({card, onClose, onDone}: Action) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return (
    <Dialog title={`Delete “${card.title}”?`} onClose={onClose}>
      <p>This removes the idea, its chat, every storyboard version and every finished video. It cannot be undone.</p>
      {card.post && <p>{card.post.posting === 'published' ? 'Posts already on Instagram stay there.' : 'Its waiting Instagram post is cancelled. Posts already on Instagram stay there.'}</p>}
      {error && <p role="alert" className="error-text">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary" autoFocus onClick={onClose}>Keep it</button>
        <button type="button" className="danger" disabled={busy} onClick={async () => {
          setBusy(true);
          try { await api('DELETE', `/api/projects/${card.id}`); onDone(); } catch (e) { setError(messageOf(e)); setBusy(false); }
        }}>Delete video</button>
      </div>
    </Dialog>
  );
}
