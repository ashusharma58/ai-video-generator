import type {Scene, Storyboard} from '@video/contract';
import {speakable, type SceneSpeech} from '@video/speech-text';
import {FPS, layoutTimeline, type Timeline} from '@video/timeline';

/**
 * Seconds per character, and the extra pause after a sentence or clause. Fitted to the
 * three Phase 0 sample videos; refit them once the ElevenLabs voices are chosen.
 */
const PER_CHARACTER = 0.064;
const SENTENCE_PAUSE = 0.5;
const CLAUSE_PAUSE = 0.18;

/** Stands in for a recording until one exists. Used for drafts only, never for an export. */
function estimateSpeech(scene: Scene): SceneSpeech {
  const characters = [...speakable(scene).text];
  const starts: number[] = [], ends: number[] = [];
  let at = 0;
  characters.forEach((c, i) => {
    starts.push(at);
    at += PER_CHARACTER;
    ends.push(at);
    if (i < characters.length - 1) at += /[.!?]/.test(c) ? SENTENCE_PAUSE : /[,;:]/.test(c) ? CLAUSE_PAUSE : 0;
  });
  return {duration: at, alignment: {characters, character_start_times_seconds: starts, character_end_times_seconds: ends}};
}

export const estimateTimeline = (board: Storyboard): Timeline =>
  layoutTimeline(board, Object.fromEntries(board.scenes.map((s) => [s.id, estimateSpeech(s)])));

export const secondsOf = (frames: number) => frames / FPS;

/** An estimate can be off, so approval is only refused when the length is clearly wrong. */
export function lengthVerdict(seconds: number): {ok: boolean; message: string} {
  const about = `about ${Math.round(seconds)} seconds`;
  if (seconds < 54) return {ok: false, message: `At ${about}, this is too short. Videos run 60 to 90 seconds, so add some narration.`};
  if (seconds > 99) return {ok: false, message: `At ${about}, this is too long. Videos run 60 to 90 seconds, so trim some narration.`};
  if (seconds < 60) return {ok: true, message: `At ${about}, this may come out shorter than 60 seconds once it is spoken.`};
  if (seconds > 90) return {ok: true, message: `At ${about}, this may come out longer than 90 seconds once it is spoken.`};
  return {ok: true, message: ''};
}
