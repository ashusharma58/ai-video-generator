import {parseStoryboard, type Scene, type Storyboard} from '@video/contract';
import {LIMITS} from '../records';
import {rewriteNarration} from './narration';

export type WordFix = {
  sceneId: string; word: string;
  /** What the caption shows instead. Empty goes back to the word itself. */
  caption?: string;
  /** What the voice says instead. Empty goes back to the word itself. */
  say?: string;
  /** The answer when the new caption reads like a different word. */
  meaning?: 'caption-only' | 'spoken';
};

/** Words a caption or a pronunciation can be set for, in the order they are spoken. */
export const wordsOf = (narration: string) => [...new Set(narration.match(/[\p{L}\p{N}]+/gu) ?? [])];

const plain = (word: string) => word.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Whether two spellings could be the same spoken word, such as "Anjali" and "Anjalee". */
export function sameWord(a: string, b: string): boolean {
  const from = [...plain(a)], to = [...plain(b)];
  let row = to.map((_, j) => j + 1);
  from.forEach((c, i) => {
    let corner = i, left = i + 1;
    row = row.map((up, j) => {
      left = Math.min(up + 1, left + 1, corner + (c === to[j] ? 0 : 1));
      corner = up;
      return left;
    });
  });
  return (row.at(-1) ?? from.length) <= 0.4 * Math.max(from.length, to.length);
}

const without = (map: Record<string, string>, word: string) => Object.fromEntries(Object.entries(map).filter(([w]) => w !== word));
const withFix = (map: Record<string, string>, word: string, value: string) => (value && value !== word ? {...map, [word]: value} : without(map, word));

export type Fixed = {board: Storyboard; retimed: boolean} | {refused: 'no-word' | 'length'} | {refused: 'meaning'};

/** Applies a fix to one scene. A caption that would show a different word needs an explicit choice first (FR-07). */
export function applyWordFix(board: Storyboard, {sceneId, word, caption, say, meaning}: WordFix): Fixed {
  const scene = board.scenes.find((s) => s.id === sceneId);
  if (!scene || !wordsOf(scene.narration).includes(word)) return {refused: 'no-word'};
  let next: Scene = scene, retimed = false;
  if (say !== undefined) next = {...next, say: withFix(next.say, word, say)};
  if (caption !== undefined) {
    if (caption && !meaning && !sameWord(word, caption)) return {refused: 'meaning'};
    if (caption && meaning === 'spoken') {
      const narration = next.narration.replace(new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, 'gu'), () => caption);
      if (narration.length < LIMITS.narrationMin || narration.length > LIMITS.narrationMax || !wordsOf(narration).length) return {refused: 'length'};
      const result = rewriteNarration(next, narration);
      next = result.scene;
      retimed = result.retimed.length > 0;
    } else next = {...next, captionSpelling: withFix(next.captionSpelling, word, caption)};
  }
  return {retimed, board: parseStoryboard({...board, scenes: board.scenes.map((s) => (s === scene ? next : s))})};
}
