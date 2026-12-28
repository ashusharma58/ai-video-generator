import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import type {Storyboard} from '../contract';
import {speakable, timeWords, type Alignment, type SceneSpeech} from '../speech-text';
import type {ClipCache} from './cache';

const exec = promisify(execFile);
export const RATE = 48000;
export type VoiceSource = 'elevenlabs' | 'stand-in';
export type Narration = SceneSpeech & {file: string; reused: boolean};
type Line = {id: string; text: string; before: string; after: string};
type Voice = {
  key: string; extension: 'mp3' | 'wav';
  /** Writes `<id>.<extension>` and `<id>.json` for each line, calling `done` as soon as a line is complete. */
  speak: (lines: Line[], out: string, done: (line: Line) => Promise<void>, signal?: AbortSignal) => Promise<void>;
};

/** The voice service refused or failed. `status` is its HTTP status. */
export class VoiceServiceError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
const STANDIN_SCRIPT = path.resolve(import.meta.dirname, '../../tools/standin_voice.py');

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in the environment. Never put it in a file that is committed.`);
  return value;
}

/** ElevenLabs speech with timestamps. A failed request is never repeated here: it may already have used credits. */
function elevenLabs(narrator: Storyboard['voice']): Voice {
  const key = setting('ELEVENLABS_API_KEY');
  const voice = setting(narrator === 'indian-english-female' ? 'ELEVENLABS_VOICE_FEMALE' : 'ELEVENLABS_VOICE_MALE');
  const model = process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2';
  return {
    key: `elevenlabs/${model}/${voice}`,
    extension: 'mp3',
    speak: async (lines, out, done, signal) => {
      for (const line of lines) {
        const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}/with-timestamps?output_format=mp3_44100_128`, {
          method: 'POST',
          headers: {'xi-api-key': key, 'content-type': 'application/json'},
          body: JSON.stringify({text: line.text, model_id: model, previous_text: line.before || undefined, next_text: line.after || undefined}),
          signal: AbortSignal.any([AbortSignal.timeout(90_000), ...(signal ? [signal] : [])]),
        });
        if (!response.ok) throw new VoiceServiceError(`ElevenLabs refused scene "${line.id}" (HTTP ${response.status})`, response.status);
        const body = (await response.json()) as {audio_base64?: string; alignment?: Alignment | null};
        if (!body.audio_base64 || !body.alignment) throw new Error(`ElevenLabs returned no audio or timing for scene "${line.id}"`);
        await fs.writeFile(path.join(out, `${line.id}.mp3`), Buffer.from(body.audio_base64, 'base64'));
        await fs.writeFile(path.join(out, `${line.id}.json`), JSON.stringify(body.alignment));
        await done(line);
      }
    },
  };
}

/** Open-source voice for exercising the pipeline without an ElevenLabs key. Not a product narrator. */
function standIn(narrator: Storyboard['voice']): Voice {
  const voice = narrator === 'indian-english-female' ? 'hf_alpha' : 'hm_omega';
  return {
    key: `stand-in/kokoro-v1.0/${voice}`,
    extension: 'wav',
    speak: async (lines, out, done, signal) => {
      const input = path.join(out, 'lines.json');
      await fs.writeFile(input, JSON.stringify(lines));
      await exec(setting('STANDIN_PYTHON'), [STANDIN_SCRIPT, setting('STANDIN_MODELS'), voice, input, out], {signal});
      for (const line of lines) await done(line);
    },
  };
}

const voiceFor = (narrator: Storyboard['voice'], source: VoiceSource) => (source === 'elevenlabs' ? elevenLabs(narrator) : standIn(narrator));
/** Names the exact provider, model and voice, so a changed setting is noticed. */
export const voiceKeyOf = (narrator: Storyboard['voice'], source: VoiceSource) => voiceFor(narrator, source).key;

/** Records one short line as an MP3, so that people can hear a narrator before choosing. */
export async function recordSample(narrator: Storyboard['voice'], source: VoiceSource, text: string, output: string, signal?: AbortSignal) {
  const voice = voiceFor(narrator, source), temp = await fs.mkdtemp(path.join(tmpdir(), 'sample-'));
  try {
    await voice.speak([{id: 'sample', text, before: '', after: ''}], temp, async () => {}, signal);
    await exec('ffmpeg', ['-v', 'error', '-y', '-i', path.join(temp, `sample.${voice.extension}`), '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '44100', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k', output], {signal});
  } finally {
    await fs.rm(temp, {recursive: true, force: true});
  }
}

async function samplesOf(file: string): Promise<Int16Array> {
  const {stdout} = await exec('ffmpeg', ['-v', 'error', '-i', file, '-f', 's16le', '-ac', '1', '-ar', String(RATE), '-'], {encoding: 'buffer', maxBuffer: 1 << 28});
  return new Int16Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength));
}

/** Narrates every scene, reusing audio whose words, voice and model have not changed. */
export async function narrate(board: Storyboard, source: VoiceSource, cache: ClipCache, signal?: AbortSignal): Promise<{speech: Record<string, Narration>; voiceKey: string}> {
  const voice = voiceFor(board.voice, source);
  const texts = board.scenes.map((s) => speakable(s).text);
  const scenes = new Map(board.scenes.map((s) => [s.id, s]));
  const lines = board.scenes.map((s, i): Line & {hash: string} => ({
    id: s.id, text: texts[i], before: texts[i - 1] ?? '', after: texts[i + 1] ?? '',
    // Neighbouring text only shapes intonation, so it does not force a new recording.
    hash: createHash('sha256').update(JSON.stringify([voice.key, texts[i]])).digest('hex').slice(0, 24),
  }));
  const speech: Record<string, Narration> = {};
  /** Refuses silent audio and unusable timing before anything is kept. */
  const load = async (id: string, file: string, timing: string, reused: boolean): Promise<Narration> => {
    const samples = await samplesOf(file);
    if (!samples.some((s) => Math.abs(s) > 1000)) throw new Error(`The audio for scene "${id}" is silent`);
    const loaded = {file, duration: samples.length / RATE, alignment: JSON.parse(await fs.readFile(timing, 'utf8')) as Alignment, reused};
    timeWords(scenes.get(id)!, loaded);
    return loaded;
  };
  const missing: typeof lines = [];
  for (const line of lines) {
    // The timing is stored last, so finding it means that the recording is complete.
    const timing = await cache.find(`${line.hash}.json`), file = timing && await cache.find(`${line.hash}.${voice.extension}`);
    if (timing && file) speech[line.id] = await load(line.id, file, timing, true);
    else missing.push(line);
  }
  if (missing.length) {
    const temp = await fs.mkdtemp(path.join(tmpdir(), 'narration-'));
    try {
      // Each line is kept as soon as it is made, so a later failure never pays for it twice.
      await voice.speak(missing, temp, async ({id}) => {
        const {hash} = missing.find((l) => l.id === id)!;
        const audio = path.join(temp, `${id}.${voice.extension}`), timing = path.join(temp, `${id}.json`);
        const made = await load(id, audio, timing, false);
        const file = await cache.add(`${hash}.${voice.extension}`, audio);
        await cache.add(`${hash}.json`, timing);
        speech[id] = {...made, file};
      }, signal);
    } finally {
      await fs.rm(temp, {recursive: true, force: true});
    }
  }
  const silent = lines.find((l) => !speech[l.id]);
  if (silent) throw new Error(`No audio was produced for scene "${silent.id}"`);
  return {speech, voiceKey: voice.key};
}

/** Places each recording at its scene's exact start and writes one 48 kHz track. */
export async function writeTrack(speech: Narration[], offsets: number[], seconds: number, output: string) {
  const track = new Float64Array(Math.round(seconds * RATE));
  for (const [i, part] of speech.entries()) {
    const at = Math.round(offsets[i] * RATE);
    (await samplesOf(part.file)).forEach((sample, n) => { if (at + n < track.length) track[at + n] += sample / 32768; });
  }
  const raw = `${output}.raw`;
  await fs.writeFile(raw, Buffer.from(Float32Array.from(track).buffer));
  // -16 LUFS with a safe peak suits phone speakers.
  await exec('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ac', '1', '-ar', String(RATE), '-i', raw, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', String(RATE), output]);
  await fs.rm(raw);
}
