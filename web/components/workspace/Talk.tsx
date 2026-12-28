'use client';
import {useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject} from 'react';
import {messageOf} from '@/lib/client/api';
import {LIMITS, type TalkEntry} from '@/lib/records';
import {useWorkspace} from './Workspace';

const RECENT = 4;
type SceneName = {id: string; title: string};
type Props = {
  scenes: SceneName[]; whole: string; scope: string | null; setScope: (id: string | null) => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>; fromVideo?: boolean; blocked: boolean; standInHint: string; children?: ReactNode;
};

/** Asks for changes in plain language. The conversation belongs to the storyboard, so it is the same on both steps. */
export function Talk({scenes, whole, scope, setScope, inputRef, fromVideo = false, blocked, standInHint, children}: Props) {
  const {view, act, flush, current} = useWorkspace();
  const [text, setText] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [all, setAll] = useState(false);
  const list = useRef<HTMLOListElement>(null), own = useRef<HTMLTextAreaElement>(null), input = inputRef ?? own;
  const {talk} = view, shown = all ? talk : talk.slice(-RECENT), last = talk.at(-1);
  // Only the conversation scrolls, never the page under it.
  useEffect(() => { list.current?.scrollTo({top: list.current.scrollHeight}); }, [talk.length, last?.state]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true); setError('');
    try {
      const saved = await flush(), {active} = current();
      if (!saved || !active) setError('Your last edit is not saved yet, so the request was not sent.');
      else {
        await act('/storyboard/revise', {versionId: active.id, rev: active.rev, request: text, sceneId: scope, fromVideo});
        setText('');
      }
    } catch (e) { setError(messageOf(e)); }
    setBusy(false);
  }
  return (
    <section className="panel" aria-labelledby="talk">
      <h2 id="talk">Ask for a change</h2>
      {talk.length > shown.length && <button type="button" className="link" onClick={() => setAll(true)}>Show {talk.length - shown.length} earlier</button>}
      <ol ref={list} className="chat talk" aria-live="polite">
        {shown.map((entry) => <Exchange key={entry.id} entry={entry} scenes={scenes} onAgain={blocked ? undefined : () => { setText(entry.request!); setScope(entry.sceneId); input.current?.focus(); }} />)}
      </ol>
      <form onSubmit={send}>
        <label>Where
          <select value={scope ?? ''} onChange={(e) => setScope(e.target.value || null)}>
            <option value="">{whole}</option>
            {scenes.map((s, i) => <option key={s.id} value={s.id}>Scene {i + 1}: {s.title}</option>)}
          </select>
        </label>
        {children}
        <label>What should change?
          <textarea ref={input} rows={3} maxLength={LIMITS.request} value={text} placeholder={last?.state === 'question' && !view.standInWriter ? 'Answer the question above' : 'Make the labels larger'} onChange={(e) => setText(e.target.value)} />
        </label>
        {view.standInWriter && <p className="muted small">{standInHint}</p>}
        {error && <p role="alert" className="error-text">{error}</p>}
        <button className="secondary" disabled={busy || blocked || !text.trim()}>{view.pending ? 'Working…' : 'Make this change'}</button>
      </form>
    </section>
  );
}

function Exchange({entry, scenes, onAgain}: {entry: TalkEntry; scenes: SceneName[]; onAgain?: () => void}) {
  const {request, sceneId, state, reply, number} = entry, at = scenes.findIndex((s) => s.id === sceneId);
  return (
    <li className="exchange">
      {request && <p className="said-user"><span className="visually-hidden">You asked: </span>{at >= 0 && <span className="muted small">Scene {at + 1}. </span>}{request}</p>}
      <p className={state === 'failed' ? 'error-text' : 'small'}>{state === 'working' ? 'Working on it…' : reply}{state === 'done' && <span className="muted"> This is version {number}.</span>}</p>
      {state === 'failed' && request && onAgain && <button type="button" className="link" onClick={onAgain}>Ask again</button>}
    </li>
  );
}
