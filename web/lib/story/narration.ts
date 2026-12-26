import {phraseOffset, type Scene} from '@video/contract';

type Token = {text: string; from: number; to: number};
const tokens = (text: string): Token[] =>
  [...text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)].map((m) => ({text: m[0], from: m.index, to: m.index + m[0].length}));

/** Pairs each old word with the new word it became, using the longest common run of words. */
function matchWords(before: Token[], after: Token[]): Map<number, number> {
  const same = (i: number, j: number) => before[i].text.toLowerCase() === after[j].text.toLowerCase();
  const best = Array.from({length: before.length + 1}, () => new Uint16Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) best[i][j] = same(i, j) ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  }
  const pairs = new Map<number, number>();
  for (let i = 0, j = 0; i < before.length && j < after.length;) {
    if (same(i, j)) pairs.set(i++, j++);
    else if (best[i + 1][j] >= best[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** Which appearance of `phrase` starts at `offset`. Zero when it does not start there. */
function appearanceAt(text: string, phrase: string, offset: number): number {
  for (let nth = 1, at = text.indexOf(phrase); at >= 0 && at <= offset; nth++, at = text.indexOf(phrase, at + 1)) if (at === offset) return nth;
  return 0;
}

/**
 * Replaces a scene's narration and keeps every movement tied to words that are
 * still spoken. `retimed` lists movements whose own words are gone, which now
 * follow the nearest remaining place and need a person to look at them.
 */
export function rewriteNarration(scene: Scene, narration: string): {scene: Scene; retimed: string[]} {
  const before = tokens(scene.narration), after = tokens(narration);
  if (!after.length) throw new Error('Narration needs at least one word');
  const pairs = matchWords(before, after);
  const retimed: string[] = [];

  const events = scene.events.map((event) => {
    const start = phraseOffset(scene.narration, event.on, event.nth), end = start + event.on.length;
    const covered = before.flatMap((t, i) => (t.to > start && t.from < end ? [i] : []));
    const kept = covered.flatMap((i) => (pairs.has(i) ? [pairs.get(i)!] : []));

    if (covered.length && kept.length === covered.length) {
      const offset = after[kept[0]].from - (before[covered[0]].from - start);
      const nth = appearanceAt(narration, event.on, offset);
      if (nth >= 1 && nth <= 9) return {...event, nth};
    }
    if (!kept.length) retimed.push(event.id);
    const previous = Math.max(-1, ...[...pairs].filter(([i]) => i < (covered[0] ?? 0)).map(([, j]) => j));
    const first = kept[0] ?? Math.min(previous + 1, after.length - 1);
    // Prefer the surviving words together, then grow until the phrase can be told apart.
    const run = kept.findIndex((j, k) => j !== first + k);
    for (let last = kept.length ? first + (run < 0 ? kept.length : run) - 1 : first; last < after.length; last++) {
      const on = narration.slice(after[first].from, after[last].to);
      const nth = appearanceAt(narration, on, after[first].from);
      if (on.length <= 80 && nth <= 9) return {...event, on, nth};
    }
    return {...event, on: after[0].text, nth: 1};
  });

  const spoken = new Set(narration.match(/[\p{L}\p{N}]+/gu));
  const keep = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).filter(([word]) => spoken.has(word)));
  return {scene: {...scene, narration, events, say: keep(scene.say), captionSpelling: keep(scene.captionSpelling)}, retimed};
}
