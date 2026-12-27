'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {api, ApiError} from '@/lib/client/api';
import {Autosaver, type SaveState} from '@/lib/client/autosave';
import {keep, kept, unsavedKey} from '@/lib/client/unsaved';
import type {Idea, ProjectView, Voice} from '@/lib/records';
import {Header} from '../Header';
import {TitleField} from './TitleField';

export type ProjectEdit = {title?: string; voice?: Voice; idea?: Partial<Idea>};
export type BoardEdit = Record<string, string>;
type Context = {
  view: ProjectView;
  userId: string;
  /** The server's values with this tab's unsaved typing on top. */
  idea: Idea; voice: Voice; narration: BoardEdit;
  /** Text too short or too long to save, by scene. */
  invalid: BoardEdit; setInvalid: (sceneId: string, text: string | null) => void;
  editProject: (edit: ProjectEdit) => void;
  editNarration: (sceneId: string, text: string) => void;
  flush: () => Promise<boolean>;
  /** Sends an action and shows the project it returns. */
  act: (path: string, body?: unknown) => Promise<ProjectView>;
  /** The newest copy, for use right after a save, before the screen has redrawn. */
  current: () => ProjectView;
  /** Looks for news from the server. */
  refresh: () => Promise<void>;
  saveState: SaveState;
};
const WorkspaceContext = createContext<Context | null>(null);
export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error('useWorkspace needs a Workspace');
  return context;
}

const mergeProject = (a: ProjectEdit, b: ProjectEdit): ProjectEdit => ({...a, ...b, ...((a.idea || b.idea) && {idea: {...a.idea, ...b.idea}})});
const mergeBoard = (a: BoardEdit, b: BoardEdit): BoardEdit => ({...a, ...b});
const boardBase = (view: ProjectView) => `${view.active?.id ?? ''}:${view.active?.rev ?? 0}`;
const URGENCY: SaveState[] = ['saved', 'saving', 'unsaved', 'retrying', 'offline', 'rejected', 'conflict', 'signed-out'];

export function Workspace({initial, user, children}: {initial: ProjectView; user: {id: string; name: string}; children: ReactNode}) {
  const [view, setView] = useState(initial);
  const [projectEdit, setProjectEdit] = useState<ProjectEdit | null>(null);
  const [boardEdit, setBoardEdit] = useState<BoardEdit | null>(null);
  const [states, setStates] = useState<{project: SaveState; board: SaveState}>({project: 'saved', board: 'saved'});
  const [invalid, setInvalidMap] = useState<BoardEdit>({});
  const path = `/api/projects/${initial.id}`;

  const live = useRef({view: initial, started: 0, applied: 0, projectBase: String(initial.rev), boardBase: boardBase(initial)});
  const savers = useRef<{project: Autosaver<ProjectEdit>; board: Autosaver<BoardEdit>} | null>(null);

  /**
   * Shows a newer copy of the project. Unsaved edits keep the revision they were
   * typed against, so the server can still tell when they would overwrite newer work.
   */
  const show = useCallback((turn: number, next: ProjectView, own?: 'project' | 'board') => {
    const now = live.current;
    if (own === 'project' || !savers.current?.project.unsaved) now.projectBase = String(next.rev);
    if (own === 'board' || !savers.current?.board.unsaved) now.boardBase = boardBase(next);
    if (turn < now.applied) return;
    now.applied = turn;
    now.view = next;
    setView(next);
  }, []);

  if (!savers.current) {
    const keys = {project: unsavedKey(user.id, `${initial.id}:idea`), board: unsavedKey(user.id, `${initial.id}:storyboard`)};
    const attempt = async (own: 'project' | 'board', send: () => Promise<ProjectView>) => {
      const turn = ++live.current.started;
      try { show(turn, await send(), own); return {ok: true as const}; }
      catch (e) { return {ok: false as const, why: e instanceof ApiError ? e.saveFailure : 'server' as const}; }
    };
    savers.current = {
      project: new Autosaver<ProjectEdit>({
        merge: mergeProject,
        save: (edit) => attempt('project', () => api('PATCH', path, {rev: Number(live.current.projectBase), ...edit})),
        onState: (project) => setStates((s) => ({...s, project})),
        remember: (patch) => { setProjectEdit(patch); keep(keys.project, patch && {patch, base: live.current.projectBase}); },
      }),
      board: new Autosaver<BoardEdit>({
        merge: mergeBoard,
        save: (narration) => {
          const [versionId, rev] = live.current.boardBase.split(':');
          return attempt('board', () => api('PATCH', `${path}/storyboard`, {versionId, rev: Number(rev), narration}));
        },
        onState: (board) => setStates((s) => ({...s, board})),
        remember: (patch) => { setBoardEdit(patch); keep(keys.board, patch && {patch, base: live.current.boardBase}); },
      }),
    };
  }
  const {project, board} = savers.current;

  const refresh = useCallback(async () => {
    const turn = live.current.started;
    try {
      const next = await api<ProjectView>('GET', path);
      // Something was saved meanwhile, so this copy may already be old.
      if (turn === live.current.started) show(turn, next);
    } catch { /* The next check, or the next save, reports a lasting problem. */ }
  }, [path, show]);

  useEffect(() => {
    project.start(); board.start();
    // Bring back text that never reached the server, such as after a crash or an expired session.
    const now = live.current;
    const oldProject = kept<ProjectEdit>(unsavedKey(user.id, `${initial.id}:idea`));
    if (oldProject && !project.unsaved) {
      const {title, voice, idea} = oldProject.patch, saved = now.view;
      const same = (title ?? saved.title) === saved.title && (voice ?? saved.voice) === saved.voice
        && Object.entries(idea ?? {}).every(([k, v]) => saved.idea[k as keyof Idea] === v);
      if (same) project.discard();
      else if (oldProject.base === now.projectBase) project.queue(oldProject.patch);
      else { setProjectEdit(oldProject.patch); project.hold(oldProject.patch); }
    }
    const oldBoard = kept<BoardEdit>(unsavedKey(user.id, `${initial.id}:storyboard`));
    if (oldBoard && !board.unsaved) {
      const scenes = new Map(now.view.active?.board.scenes.map((s) => [s.id, s.narration]));
      const patch = Object.fromEntries(Object.entries(oldBoard.patch).filter(([id, text]) => scenes.has(id) && scenes.get(id) !== text));
      if (!Object.keys(patch).length) board.discard();
      else if (oldBoard.base === now.boardBase) board.queue(patch);
      else { setBoardEdit(patch); board.hold(patch); }
    }
    void refresh();
    const back = () => { if (document.visibilityState === 'visible') void refresh(); };
    const online = () => { for (const s of [project, board]) if (s.state === 'offline' || s.state === 'retrying') void s.flush(); };
    const leaving = (e: BeforeUnloadEvent) => { if (project.unsaved || board.unsaved) e.preventDefault(); };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', online);
    window.addEventListener('beforeunload', leaving);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', online);
      window.removeEventListener('beforeunload', leaving);
      for (const s of [project, board]) { if (s.state !== 'conflict' && s.state !== 'signed-out') void s.flush(); s.stop(); }
    };
  }, [project, board, refresh, user.id, initial.id]);

  // While something is being written, check on it, less often as time passes.
  const pendingId = view.pending?.id;
  useEffect(() => {
    if (!pendingId) return;
    let wait = 700, timer: ReturnType<typeof setTimeout>, over = false;
    const check = async () => { await refresh(); wait = Math.min(wait * 1.4, 5_000); if (!over) timer = setTimeout(check, wait); };
    timer = setTimeout(check, wait);
    return () => { over = true; clearTimeout(timer); };
  }, [pendingId, refresh]);

  // A video takes minutes, so it is checked at a steady, slower pace. It carries on if nobody is looking.
  const makingId = view.job?.active ? view.job.id : null;
  useEffect(() => {
    if (!makingId) return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 3_000);
    return () => clearInterval(timer);
  }, [makingId, refresh]);

  // A post moves by itself: quickly once it has started, and at its time when it is scheduled.
  const post = view.publishing.posts.find((p) => p.live);
  const postPace = !post || post.state === 'attention' ? null : post.state === 'scheduled' ? 20_000 : 3_000;
  useEffect(() => {
    if (!postPace) return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, postPace);
    return () => clearInterval(timer);
  }, [postPace, refresh]);

  const state = URGENCY[Math.max(URGENCY.indexOf(states.project), URGENCY.indexOf(states.board))];
  const context = useMemo<Context>(() => ({
    view, userId: user.id, refresh, saveState: state, invalid,
    idea: {...view.idea, ...projectEdit?.idea}, voice: projectEdit?.voice ?? view.voice, narration: boardEdit ?? {},
    setInvalid: (id, text) => setInvalidMap(({[id]: _, ...rest}) => (text === null ? rest : {...rest, [id]: text})),
    editProject: (edit) => project.queue(edit),
    editNarration: (id, text) => board.queue({[id]: text}),
    flush: async () => (await Promise.all([project.flush(), board.flush()])).every(Boolean),
    current: () => live.current.view,
    act: async (suffix, body) => {
      const turn = ++live.current.started;
      const next = await api<ProjectView>('POST', `${path}${suffix}`, body);
      show(turn, next);
      return next;
    },
  }), [view, state, invalid, projectEdit, boardEdit, project, board, path, show, refresh, user.id]);

  async function decide(mine: boolean) {
    const turn = ++live.current.started;
    try {
      const next = await api<ProjectView>('GET', path);
      for (const [name, saver] of [['project', project], ['board', board]] as const) {
        if (saver.state !== 'conflict') continue;
        show(turn, next, name);
        if (mine) void saver.resume(); else saver.discard();
      }
    } catch { /* Still in conflict; the choice stays on screen. */ }
  }

  return (
    <WorkspaceContext value={context}>
      <Header name={user.name} beforeSignOut={context.flush}>
        <TitleField title={projectEdit?.title ?? view.title} onChange={(title) => project.queue({title})} />
        <SaveStatus state={state} invalid={Object.keys(invalid).length > 0} />
      </Header>
      <Steps view={view} onLeave={context.flush} />
      {state === 'conflict' && (
        <div role="alert" className="banner bad row">
          <p>This video was changed somewhere else, perhaps in another tab. Your latest typing here is not saved.</p>
          <button type="button" className="secondary" onClick={() => decide(false)}>Use the saved version</button>
          <button type="button" className="secondary" onClick={() => decide(true)}>Keep my typing</button>
        </div>
      )}
      {state === 'signed-out' && <SignedOut />}
      {children}
    </WorkspaceContext>
  );
}

function SignedOut() {
  const pathname = usePathname();
  return (
    <div role="alert" className="banner bad row">
      <p>Your session has ended. Your unsaved typing is kept on this device and comes back after you sign in.</p>
      {/* A plain link, so the page starts fresh as whoever signs in. */}
      <a className="button secondary" href={`/sign-in?next=${encodeURIComponent(pathname)}`}>Sign in</a>
    </div>
  );
}

const SAVE_TEXT: Record<SaveState, string> = {
  saved: 'Saved', unsaved: 'Not saved yet', saving: 'Saving…', retrying: 'Save failed. Trying again…',
  offline: 'Offline. Kept on this device', conflict: 'Not saved', 'signed-out': 'Not saved', rejected: 'Could not save',
};
function SaveStatus({state, invalid}: {state: SaveState; invalid: boolean}) {
  const bad = invalid || !['saved', 'unsaved', 'saving'].includes(state);
  // Only trouble is announced; reading out every "Saved" would be noise.
  return <p className={`save ${bad ? 'save-bad' : ''}`} role={bad ? 'status' : undefined}>{invalid && state === 'saved' ? 'One scene is not saved' : SAVE_TEXT[state]}</p>;
}

function Steps({view, onLeave}: {view: ProjectView; onLeave: () => void}) {
  const pathname = usePathname();
  const steps = [
    {slug: 'idea', label: 'Idea', open: true}, {slug: 'storyboard', label: 'Storyboard', open: Boolean(view.active ?? view.pending ?? view.problem)},
    {slug: 'video', label: 'Video', open: Boolean(view.approvedVersionId)}, {slug: 'publish', label: 'Publish', open: Boolean(view.publishing.approvedVideoId ?? view.publishing.posts.length)},
  ];
  return (
    <nav aria-label="Steps" className="steps">
      <ol>
        {steps.map(({slug, label, open}, i) => {
          const here = pathname.endsWith(`/${slug}`);
          return (
            <li key={slug}>
              {open ? <Link href={`/projects/${view.id}/${slug}`} aria-current={here ? 'step' : undefined} onClick={onLeave}><b>{i + 1}</b>{label}</Link>
                : <span aria-disabled="true"><b>{i + 1}</b>{label}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
