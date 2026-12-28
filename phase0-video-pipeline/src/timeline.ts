import {phraseOffset, type Scene, type Storyboard} from './contract';
import {timeWords, type SceneSpeech} from './speech-text';

export const FPS = 30;
export const WIDTH = 1080;
export const HEIGHT = 1920;
/** Silence around each scene's speech, in frames. */
const LEAD = 8;
const TAIL = 12;
const FINAL_HOLD = 45;
/** How far each scene's closing pause may shrink or grow to bring a near miss into 60–90 seconds, in frames. */
const PACE = {tighter: 6, looser: 15};
/** How long the finished picture stays up after its last movement, in frames. */
const PICTURE_HOLD = 27;
const CAPTION_HOLD = 14;
const CAPTION_CHARS = 54;
const LINE_CHARS = 30;

export type Word = {text: string; start: number; end: number};
export type Caption = {lines: Word[][]; start: number; end: number};
export type Cue = {eventId: string; frame: number; frames: number};
export type TimedScene = {scene: Scene; frames: number; captions: Caption[]; cues: Cue[]; nextContinues: boolean; last: boolean};
export type Timeline = {frames: number; speechOffsets: number[]; scenes: TimedScene[]};

const sizeOf = (words: Word[]) => words.reduce((n, w) => n + w.text.length + 1, -1);

/** Splits a sentence into evenly sized captions, preferring breaks after punctuation. */
function splitSentence(words: Word[]): Word[][] {
  const total = sizeOf(words);
  const target = total / Math.ceil(total / CAPTION_CHARS);
  const best: {cost: number; from: number}[] = [{cost: 0, from: 0}];
  for (let to = 1; to <= words.length; to++) {
    best[to] = {cost: Infinity, from: to - 1};
    for (let from = to - 1; from >= 0; from--) {
      const size = sizeOf(words.slice(from, to));
      if (size > CAPTION_CHARS && to - from > 1) break;
      const breakCost = to === words.length || /[,;:]$/.test(words[to - 1].text) ? 0 : 120;
      const cost = best[from].cost + (size - target) ** 2 + breakCost;
      if (cost < best[to].cost) best[to] = {cost, from};
    }
  }
  const groups: Word[][] = [];
  for (let to = words.length; to > 0; to = best[to].from) groups.unshift(words.slice(best[to].from, to));
  return groups;
}

function wrap(words: Word[]): Word[][] {
  if (sizeOf(words) <= LINE_CHARS || words.length === 1) return [words];
  const widest = (at: number) => Math.max(sizeOf(words.slice(0, at)), sizeOf(words.slice(at)));
  let best = 1;
  for (let at = 2; at < words.length; at++) if (widest(at) < widest(best)) best = at;
  return [words.slice(0, best), words.slice(best)];
}

export function groupCaptions(words: Word[], sceneFrames: number): Caption[] {
  const sentences: Word[][] = [[]];
  for (const word of words) {
    sentences.at(-1)!.push(word);
    if (/[.!?]["”’]?$/.test(word.text)) sentences.push([]);
  }
  const groups = sentences.filter((s) => s.length > 0).flatMap(splitSentence);
  return groups.map((group, i) => ({
    lines: wrap(group),
    start: group[0].start,
    // Hold through short pauses so captions do not flicker, but clear on long ones.
    end: Math.min(groups[i + 1]?.[0].start ?? sceneFrames, group.at(-1)!.end + CAPTION_HOLD),
  }));
}

/** Lays out every scene without judging the total, so a draft of any length can be previewed. `pace` lengthens each closing pause. */
export function layoutTimeline(board: Storyboard, speech: Record<string, SceneSpeech>, pace = 0): Timeline {
  let cursor = 0;
  const speechOffsets: number[] = [];
  const scenes = board.scenes.map((scene, index): TimedScene => {
    const measured = speech[scene.id];
    if (!measured) throw new Error(`Scene "${scene.id}" has no narration audio`);
    const last = index === board.scenes.length - 1;
    const timed = timeWords(scene, measured).map((w) => ({
      ...w, start: LEAD + Math.round(w.start * FPS), end: LEAD + Math.round(w.end * FPS),
    }));

    const cues = scene.events.map((event): Cue => {
      const offset = phraseOffset(scene.narration, event.on, event.nth);
      const word = timed.findLast((w) => w.offset <= offset)!;
      const length = Math.max(1, Math.round((event.durationMs / 1000) * FPS));
      const frame = Math.max(0, word.start - Math.round((event.leadMs / 1000) * FPS));
      return {eventId: event.id, frame, frames: length};
    });

    const frames = Math.max(
      LEAD + Math.ceil(measured.duration * FPS) + (last ? FINAL_HOLD : TAIL) + pace,
      ...cues.map((c) => c.frame + c.frames + PICTURE_HOLD),
    );

    const captionWords = timed.map(({text, start, end}) => ({
      text: text.replace(/[\p{L}\p{N}]+/gu, (w) => (Object.hasOwn(scene.captionSpelling, w) ? scene.captionSpelling[w] : w)),
      start, end,
    }));
    speechOffsets.push((cursor + LEAD) / FPS);
    cursor += frames;
    return {scene, frames, cues, captions: groupCaptions(captionWords, frames), nextContinues: board.scenes[index + 1]?.continues ?? false, last};
  });
  return {frames: cursor, speechOffsets, scenes};
}

/** The recorded narration makes the video too short or too long, so its words have to change. */
export class LengthError extends Error {
  constructor(readonly seconds: number) {
    super(`The video would be ${seconds.toFixed(1)}s, outside 60–90s. Edit the narration and approve it again.`);
  }
}

export function buildTimeline(board: Storyboard, speech: Record<string, SceneSpeech>): Timeline {
  const natural = layoutTimeline(board, speech), seconds = natural.frames / FPS;
  const fits = (t: Timeline) => t.frames >= 60 * FPS && t.frames <= 90 * FPS;
  if (fits(natural)) return natural;
  // Only the silence between scenes may move (PRD 8.4). The speech itself is never sped up, slowed or cut.
  const step = seconds < 60 ? 1 : -1, most = seconds < 60 ? PACE.looser : PACE.tighter;
  for (let by = 1; by <= most; by++) {
    const paced = layoutTimeline(board, speech, by * step);
    if (fits(paced)) return paced;
  }
  throw new LengthError(seconds);
}
