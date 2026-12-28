'use client';
import {useRouter} from 'next/navigation';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {api, messageOf} from '@/lib/client/api';
import {LIMITS, type IdeaSuggestion, type MessageView} from '@/lib/records';
import {VoiceChoice} from '../VoiceChoice';
import {useWorkspace} from './Workspace';

const EXAMPLES = ['Why does the moon change shape?', 'How does a pressure cooker save time?', 'Simple or compound interest?'];
export const ideaText = (idea: IdeaSuggestion) => `${idea.topic}\nAngle: ${idea.angle}\nTakeaway: ${idea.takeaway}`;

function Count({text, max}: {text: string; max: number}) {
  const n = text.length;
  return n > max * 0.8 ? <span className={n > max ? 'error-text' : 'muted'}>{n.toLocaleString('en-IN')} of {max.toLocaleString('en-IN')} characters</span> : null;
}

export function IdeaStep() {
  const {view, idea, voice, editProject, flush, act} = useWorkspace();
  const router = useRouter();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [replaced, setReplaced] = useState<string | null>(null);
  const topicRef = useRef<HTMLTextAreaElement>(null);
  const tooLong = idea.topic.length > LIMITS.topic || idea.notes.length > LIMITS.notes || idea.audience.length > LIMITS.audience;
  const type = (field: 'topic' | 'audience' | 'notes', text: string, max: number) => {
    setReplaced(null);
    // Text over the limit stays in view, so nothing pasted is cut silently.
    editProject({idea: {[field]: text}});
    if (text.length <= max) setError('');
  };

  function use(suggestion: IdeaSuggestion) {
    setReplaced(idea.topic.trim() ? idea.topic : null);
    editProject({idea: {topic: ideaText(suggestion)}});
    topicRef.current?.focus();
    api('POST', `/api/projects/${view.id}/events`, {name: 'topic.selected'}).catch(() => {});
  }
  async function create(event: FormEvent) {
    event.preventDefault();
    if (!idea.topic.trim()) { setError('Enter a topic first.'); topicRef.current?.focus(); return; }
    setBusy(true); setError('');
    try {
      if (!(await flush())) throw new Error('unsaved');
      await act('/storyboard');
      router.push(`/projects/${view.id}/storyboard`);
    } catch (e) {
      setError((e as Error).message === 'unsaved' ? 'Your idea is not saved yet, so writing has not started. Fix that first.' : messageOf(e));
      setBusy(false);
    }
  }

  return (
    <main className="page split">
      <form onSubmit={create}>
        <h1>What do you want to explain?</h1>
        <label>Topic
          <textarea ref={topicRef} rows={4} value={idea.topic} placeholder="For example: Why does the moon change shape?" aria-describedby="topic-help"
            onChange={(e) => type('topic', e.target.value, LIMITS.topic)} />
        </label>
        <p id="topic-help" className="muted small">One question works best. Videos are in English and run 60 to 90 seconds. <Count text={idea.topic} max={LIMITS.topic} /></p>
        {!idea.topic && (
          <p className="examples small"><span className="muted">Or try</span> {EXAMPLES.map((topic) => <button key={topic} type="button" className="link" onClick={() => { editProject({idea: {topic}}); topicRef.current?.focus(); }}>{topic}</button>)}</p>
        )}
        {replaced !== null && <p role="status" className="small">Topic replaced. <button type="button" className="link" onClick={() => { editProject({idea: {topic: replaced}}); setReplaced(null); }}>Undo</button></p>}
        <label>Who is it for? <span className="optional">Optional</span>
          <input value={idea.audience} maxLength={LIMITS.audience} placeholder="For example: Class 8 students" onChange={(e) => type('audience', e.target.value, LIMITS.audience)} />
        </label>
        <label>Your notes <span className="optional">Optional</span>
          <textarea className="tall" value={idea.notes} aria-describedby="notes-help" onChange={(e) => type('notes', e.target.value, LIMITS.notes)} />
        </label>
        <p id="notes-help" className="muted small">Paste facts, figures or a lesson plan. Nothing is looked up online, so figures should come from here. <Count text={idea.notes} max={LIMITS.notes} /></p>
        <VoiceChoice value={voice} onChange={(v) => editProject({voice: v})} />
        {view.active && <p className="muted small">Writing again makes a new version. The current storyboard stays in the version list.</p>}
        {error && <p role="alert" className="error-text">{error}</p>}
        <button className="primary" disabled={busy || tooLong || Boolean(view.pending)}>
          {busy || view.pending ? 'Writing…' : view.active ? 'Write a new storyboard' : 'Create storyboard'}
        </button>
      </form>
      <Brainstorm projectId={view.id} onUse={use} />
    </main>
  );
}

function Brainstorm({projectId, onUse}: {projectId: string; onUse: (idea: IdeaSuggestion) => void}) {
  const [messages, setMessages] = useState<MessageView[]>([]), [text, setText] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const path = `/api/projects/${projectId}/ideas`;
  useEffect(() => { api<MessageView[]>('GET', path).then(setMessages).catch((e) => setError(messageOf(e))); }, [path]);
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true); setError('');
    try { setMessages(await api('POST', path, {text})); setText(''); }
    catch (e) { setError(messageOf(e)); }
    setBusy(false);
  }
  return (
    <aside className="panel" aria-label="Find a topic">
      <h2>Not sure yet?</h2>
      <p className="muted small">Say what you teach, and get a few topics of the right size.</p>
      <ol className="chat" aria-live="polite">
        {messages.map((m) => (
          <li key={m.id} className={`said said-${m.role}`}>
            {m.standIn && <span className="tag">Stand-in</span>}
            <p>{m.text}</p>
            <Suggestions ideas={m.ideas} onUse={onUse} />
          </li>
        ))}
      </ol>
      <form onSubmit={send}>
        <label>Message<textarea rows={2} value={text} maxLength={LIMITS.topic} placeholder="I teach beginner astronomy" onChange={(e) => setText(e.target.value)} /></label>
        {error && <p role="alert" className="error-text">{error}</p>}
        <button className="secondary" disabled={busy || !text.trim()}>{busy ? 'Thinking…' : 'Suggest topics'}</button>
      </form>
    </aside>
  );
}

export function Suggestions({ideas, onUse}: {ideas: IdeaSuggestion[]; onUse: (idea: IdeaSuggestion) => void}) {
  if (!ideas.length) return null;
  return (
    <ul className="ideas">
      {ideas.map((idea) => (
        <li key={idea.topic}>
          <h3>{idea.topic}</h3>
          <p className="small">{idea.angle}</p>
          <button type="button" className="link" aria-label={`Use this topic: ${idea.topic}`} onClick={() => onUse(idea)}>Use this topic</button>
        </li>
      ))}
    </ul>
  );
}
