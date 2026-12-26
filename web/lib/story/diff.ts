import {isDeepStrictEqual} from 'node:util';
import type {Scene, Storyboard} from '@video/contract';

const list = (items: string[]) => new Intl.ListFormat('en-IN', {type: 'conjunction'}).format(items);

/** Describes a change from the two storyboards themselves, not from what the request claimed. */
export function describeChange(before: Storyboard, after: Storyboard): {summary: string; changedScenes: string[]; story: boolean} {
  const old = new Map(before.scenes.map((s) => [s.id, s]));
  const changedScenes: string[] = [];
  const parts: string[] = [];
  /** Whether what is said changes, which needs the storyboard approved again (PRD Flow D). */
  let story = false;
  after.scenes.forEach((scene, i) => {
    const was = old.get(scene.id);
    if (!was) { story = true; changedScenes.push(scene.id); parts.push(`added scene ${i + 1}`); return; }
    const differs = (...keys: (keyof Scene)[]) => keys.some((k) => !isDeepStrictEqual(was[k], scene[k]));
    const what = [
      differs('narration') && 'narration', differs('say') && 'pronunciation', differs('captionSpelling') && 'caption spelling',
      differs('labelScale') && 'label size', differs('visual', 'title', 'continues') && 'picture',
      differs('events') && !differs('narration') && 'movement timing',
    ].filter((w) => w !== false);
    if (!what.length) return;
    if (differs('narration', 'say')) story = true;
    changedScenes.push(scene.id);
    parts.push(`scene ${i + 1} ${list(what)}`);
  });
  const ids = new Set(after.scenes.map((s) => s.id));
  const removed = before.scenes.filter((s) => !ids.has(s.id)).length;
  if (removed) story = true;
  if (removed) parts.push(`removed ${removed} ${removed === 1 ? 'scene' : 'scenes'}`);
  const kept = after.scenes.filter((s) => old.has(s.id)).map((s) => s.id);
  if (!isDeepStrictEqual(kept, before.scenes.filter((s) => ids.has(s.id)).map((s) => s.id))) { story = true; parts.push('scene order'); }
  if (before.title !== after.title) parts.push('video title');
  return {summary: parts.length ? `Changed: ${list(parts)}.` : '', changedScenes, story};
}
