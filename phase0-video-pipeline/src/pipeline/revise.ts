import {isDeepStrictEqual} from 'node:util';
import {parseStoryboard, type Scene, type Storyboard} from '../contract';

export type ChangeKind = 'visual' | 'caption' | 'narration';
export type Revision = {request: string; scene: string; set: Partial<Scene>};

const kindOf: Record<keyof Scene, ChangeKind> = {
  id: 'visual', purpose: 'visual', title: 'visual', visual: 'visual', events: 'visual', continues: 'visual', labelScale: 'visual',
  captionSpelling: 'caption', narration: 'narration', say: 'narration',
};

/**
 * Applies a change to one scene and reports what it touched, judged from the
 * data itself rather than from how the request was worded (PRD Flow D).
 */
export function applyRevision(board: Storyboard, revision: Revision): {board: Storyboard; kinds: ChangeKind[]; needsStoryApproval: boolean} {
  const before = board.scenes.find((s) => s.id === revision.scene);
  if (!before) throw new Error(`There is no scene "${revision.scene}"`);
  if (revision.set.id && revision.set.id !== before.id) throw new Error('A revision cannot rename a scene');
  const next = parseStoryboard({...board, scenes: board.scenes.map((s) => (s === before ? {...s, ...revision.set} : s))});
  const after = next.scenes.find((s) => s.id === revision.scene)!;
  const changed = (Object.keys(kindOf) as (keyof Scene)[]).filter((key) => !isDeepStrictEqual(before[key], after[key]));
  if (!changed.length) throw new Error('This revision changes nothing');
  const kinds = [...new Set(changed.map((key) => kindOf[key]))];
  return {board: next, kinds, needsStoryApproval: kinds.includes('narration')};
}
