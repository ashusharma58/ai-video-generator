import type {Scene} from './contract';

/** Per-character timing, in the shape ElevenLabs returns as `alignment`. */
export type Alignment = {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
};
export type SceneSpeech = {alignment: Alignment; duration: number};

/** One written word, and where its spoken form sits in the text sent to the voice. */
export type WordSpan = {text: string; offset: number; from: number; to: number};

/** Builds the text for the voice while remembering which written word each part came from. */
export function speakable(scene: Pick<Scene, 'narration' | 'say'>): {text: string; words: WordSpan[]} {
  const words: WordSpan[] = [];
  let text = '';
  for (const match of scene.narration.matchAll(/\S+/gu)) {
    if (text) text += ' ';
    const spoken = match[0].replace(/[\p{L}\p{N}]+/gu, (word) => (Object.hasOwn(scene.say, word) ? scene.say[word] : word));
    words.push({text: match[0], offset: match.index, from: text.length, to: text.length + spoken.length});
    text += spoken;
  }
  return {text, words};
}

export type TimedWord = {text: string; offset: number; start: number; end: number};

/**
 * Reads each written word's spoken time from the voice's own timing data.
 * Anything missing or inconsistent throws: FR-07 forbids invented timings.
 */
export function timeWords(scene: Scene, speech: SceneSpeech): TimedWord[] {
  const fail = (why: string): never => { throw new Error(`Scene "${scene.id}": ${why}`); };
  const {characters, character_start_times_seconds: starts, character_end_times_seconds: ends} = speech.alignment;
  const {text, words} = speakable(scene);
  if (characters.join('') !== text) fail("the voice's timing does not match the approved narration");
  if (starts.length !== characters.length || ends.length !== characters.length) fail('timing data is incomplete');
  let previous = 0;
  starts.forEach((start, i) => {
    if (!(start >= previous && ends[i] >= start && ends[i] <= speech.duration + 0.1)) fail(`timing goes backwards or past the audio at character ${i}`);
    previous = start;
  });
  // A provider may return one entry per code point, so index by string position.
  const entryAt = characters.flatMap((c, i) => Array<number>(c.length).fill(i));
  return words.map(({text: written, offset, from, to}) => ({
    text: written, offset, start: starts[entryAt[from]], end: ends[entryAt[to - 1]],
  }));
}
