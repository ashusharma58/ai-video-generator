'use client';
import {useId, useState} from 'react';
import type {TimedScene} from '@video/timeline';
import {LIMITS} from '@/lib/records';
import {describeMovement, PICTURES} from '@/lib/story/describe';
import {ScenePreview} from '../ScenePreview';
import {WordFixes} from './WordFixes';
import {useWorkspace} from './Workspace';

type Props = {
  index: number; timed: TimedScene; seconds: number; locked: boolean; changed: boolean; retimed: boolean;
  playing: boolean; onPlay: (on: boolean) => void; onAsk?: () => void;
};

const problemWith = (text: string) =>
  text.trim().length < LIMITS.narrationMin || !/[\p{L}\p{N}]/u.test(text) ? 'Not saved: this scene needs a few more words.'
  : text.length > LIMITS.narrationMax ? `Not saved: this is ${text.length - LIMITS.narrationMax} characters over the limit for one scene.` : '';

export function SceneCard({index, timed, seconds, locked, changed, retimed, playing, onPlay, onAsk}: Props) {
  const {narration, invalid, setInvalid, editNarration} = useWorkspace();
  const {scene} = timed, id = useId();
  const [checked, setChecked] = useState(false);
  const text = invalid[scene.id] ?? narration[scene.id] ?? scene.narration;
  const problem = problemWith(text), movement = describeMovement(scene);
  return (
    <li id={`scene-${scene.id}`} className="scene">
      <div className="scene-picture">
        <ScenePreview timed={timed} playing={playing} onEnd={() => onPlay(false)} label={`Scene ${index + 1} picture: ${PICTURES[scene.visual.component]}, titled ${scene.title}`} />
        <button type="button" className="secondary small" aria-label={`${playing ? 'Stop' : 'Play'} scene ${index + 1}`} onClick={() => { onPlay(!playing); setChecked(true); }}>{playing ? 'Stop' : 'Play without sound'}</button>
      </div>
      <div className="scene-words">
        <h2>Scene {index + 1} <span className="muted">about {Math.round(seconds)} seconds</span> {changed && <span className="tag">Changed</span>}</h2>
        <p className="muted small">{scene.purpose}. {PICTURES[scene.visual.component]}.</p>
        <label htmlFor={id} className="visually-hidden">Narration for scene {index + 1}</label>
        <textarea id={id} className="narration" value={text} readOnly={locked} aria-invalid={Boolean(problem)} aria-describedby={problem ? `${id}-problem` : undefined}
          onChange={(e) => {
            const next = e.target.value, bad = Boolean(problemWith(next));
            setInvalid(scene.id, bad ? next : null);
            if (!bad) editNarration(scene.id, next);
          }} />
        {problem && <p id={`${id}-problem`} role="alert" className="error-text">{problem}</p>}
        {retimed && !checked && <p className="small attention">You changed words that a movement was tied to. It now follows the words nearby, so play the scene and check that it still fits.</p>}
        {movement.length > 0 && (
          <details>
            <summary>What moves, and when</summary>
            <ul className="movement">{movement.map((m) => <li key={m.id}><q>{m.on}</q> {m.what}</li>)}</ul>
          </details>
        )}
        {onAsk && (
          <details className="fix">
            <summary>Fix a spelling or pronunciation</summary>
            <WordFixes scene={scene} disabled={locked || Boolean(problem)} />
          </details>
        )}
        {onAsk && <button type="button" className="link" disabled={locked} onClick={onAsk}>Ask for a change to this scene</button>}
      </div>
    </li>
  );
}
