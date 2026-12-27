'use client';
import {useState, type FormEvent} from 'react';
import type {Scene} from '@video/contract';
import {ApiError, messageOf} from '@/lib/client/api';
import {wordsOf} from '@/lib/story/words';
import {useWorkspace} from './Workspace';

type Fix = {word: string; caption?: string; say?: string; meaning?: 'caption-only' | 'spoken'};

/** Corrects one word without the writer: how the captions spell it, or how the narrator says it. */
export function WordFixes({scene, disabled}: {scene: Scene; disabled: boolean}) {
  const {act, flush, current} = useWorkspace();
  const [picked, setWord] = useState(''), [caption, setCaption] = useState(''), [say, setSay] = useState('');
  const [error, setError] = useState(''), [conflict, setConflict] = useState(''), [busy, setBusy] = useState(false);
  const words = wordsOf(scene.narration), word = words.includes(picked) ? picked : '';
  const fixes = words.filter((w) => scene.say[w] || scene.captionSpelling[w]), off = disabled || busy;

  async function save(fix: Fix) {
    setBusy(true); setError(''); setConflict('');
    try {
      const saved = await flush(), {active} = current();
      if (!saved || !active) setError('Your last edit is not saved yet, so nothing else was changed.');
      else {
        await act('/storyboard/words', {versionId: active.id, rev: active.rev, sceneId: scene.id, ...fix});
        setWord(''); setCaption(''); setSay('');
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'meaning') setConflict(e.message); else setError(messageOf(e));
    }
    setBusy(false);
  }
  const typed = (): Fix => ({word, ...(caption.trim() && {caption: caption.trim()}), ...(say.trim() && {say: say.trim()})});
  const change = (set: (text: string) => void) => (e: {target: {value: string}}) => { set(e.target.value); setConflict(''); };
  return (
    <div className="words">
      {fixes.length > 0 && (
        <ul>{fixes.map((w) => (
          <li key={w}>
            <strong>{w}</strong>{scene.say[w] && <> is said “{scene.say[w]}”</>}{scene.say[w] && scene.captionSpelling[w] && ' and'}{scene.captionSpelling[w] && <> is shown as “{scene.captionSpelling[w]}”</>}{' '}
            <button type="button" className="link" disabled={off} aria-label={`Undo the fix for ${w}`} onClick={() => save({word: w, ...(scene.captionSpelling[w] && {caption: ''}), ...(scene.say[w] && {say: ''})})}>Undo</button>
          </li>
        ))}</ul>
      )}
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); void save(typed()); }}>
        <label>Word
          <select value={word} disabled={off} onChange={change(setWord)}><option value="">Choose a word</option>{words.map((w) => <option key={w}>{w}</option>)}</select>
        </label>
        <label>Show it in captions as <span className="optional">Optional</span><input value={caption} disabled={off} maxLength={30} placeholder="Anjalee" onChange={change(setCaption)} /></label>
        <label>Say it as <span className="optional">Optional</span><input value={say} disabled={off} maxLength={60} placeholder="un-juh-lee" onChange={change(setSay)} /></label>
        {conflict && (
          <div role="alert" className="attention conflict">
            <p>{conflict}</p>
            <button type="button" className="secondary small" disabled={off} onClick={() => save({...typed(), meaning: 'spoken'})}>Change what is said too</button>
            <button type="button" className="secondary small" disabled={off} onClick={() => save({...typed(), meaning: 'caption-only'})}>Change only the caption</button>
          </div>
        )}
        {error && <p role="alert" className="error-text">{error}</p>}
        {!conflict && <button className="secondary" disabled={off || !word || !(caption.trim() || say.trim())}>{busy ? 'Saving…' : 'Fix this word'}</button>}
      </form>
    </div>
  );
}
