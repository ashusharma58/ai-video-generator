import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import type {Storyboard} from '../contract';
import {speakable, type Alignment, type SceneSpeech} from '../speech-text';

const exec = promisify(execFile);
export const RATE = 48000;
export type VoiceSource = 'elevenlabs' | 'stand-in';
export type Narration = SceneSpeech & {file: string; reused: boolean};
type Line = {id: string; text: string; before: string; after: string};
type Voice = {key: string; speak: (lines: Line[], out: string) => Promise<void>};

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in the environment. Never put it in a file that is committed.`);
  return value;
}

/** ElevenLabs speech with timestamps. A failed request is never repeated here: it may already have used credits. */
function elevenLabs(narrator: Storyboard['voice']): Voice {
  const key = setting('ELEVENLABS_API_KEY');
  const voice = setting(narrator === 'indian-english-female' ? 'ELEVENLABS_VOICE_FEMALE' : 'ELEVENLABS_VOICE_MALE');
  const model = process.env.ELEVENLABS_MODEL ?? 'eleven_multilingual_v2';
  return {
    key: `elevenlabs/${model}/${voice}`,
    speak: async (lines, out) => {
      for (const line of lines) {
        const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}/with-timestamps?output_format=mp3_44100_128`, {
          method: 'POST',
          headers: {'xi-api-key': key, 'content-type': 'application/json'},
          body: JSON.stringify({text: line.text, model_id: model, previous_text: line.before || undefined, next_text: line.after || undefined}),
          signal: AbortSignal.timeout(90_000),
        });
        if (!response.ok) throw new Error(`ElevenLabs refused scene "${line.id}" (HTTP ${response.status})`);
        const body = (await response.json()) as {audio_base64?: string; alignment?: Alignment | null};
        if (!body.audio_base64 || !body.alignment) throw new Error(`ElevenLabs returned no audio or timing for scene "${line.id}"`);
        await fs.writeFile(path.join(out, `${line.id}.mp3`), Buffer.from(body.audio_base64, 'base64'));
        await fs.writeFile(path.join(out, `${line.id}.json`), JSON.stringify(body.alignment));
      }
    },
  };
}

/** Open-source voice for exercising the pipeline without an ElevenLabs key. Not a product narrator. */
function standIn(narrator: Storyboard['voice']): Voice {
  const voice = narrator === 'indian-english-female' ? 'hf_alpha' : 'hm_omega';
  return {
    key: `stand-in/kokoro-v1.0/${voice}`,
    speak: async (lines, out) => {
      const input = path.join(out, 'lines.json');
      await fs.writeFile(input, JSON.stringify(lines));
      await exec(setting('STANDIN_PYTHON'), ['tools/standin_voice.py', setting('STANDIN_MODELS'), voice, input, out]);
    },
  };
}

async function samplesOf(file: string): Promise<Int16Array> {
  const {stdout} = await exec('ffmpeg', ['-v', 'error', '-i', file, '-f', 's16le', '-ac', '1', '-ar', String(RATE), '-'], {encoding: 'buffer', maxBuffer: 1 << 28});
  return new Int16Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength));
}

/** Narrates every scene, reusing audio whose words, voice and model have not changed. */
export async function narrate(board: Storyboard, source: VoiceSource, cache: string): Promise<{speech: Record<string, Narration>; voiceKey: string}> {
  const voice = source === 'elevenlabs' ? elevenLabs(board.voice) : standIn(board.voice);
  const texts = board.scenes.map((s) => speakable(s).text);
  const lines = board.scenes.map((s, i): Line & {hash: string} => ({
    id: s.id, text: texts[i], before: texts[i - 1] ?? '', after: texts[i + 1] ?? '',
    // Neighbouring text only shapes intonation, so it does not force a new recording.
    hash: createHash('sha256').update(JSON.stringify([voice.key, texts[i]])).digest('hex').slice(0, 24),
  }));
  await fs.mkdir(cache, {recursive: true});
  const cached = new Set(await fs.readdir(cache));
  const missing = lines.filter((l) => !cached.has(`${l.hash}.json`));
  if (missing.length) {
    const temp = await fs.mkdtemp(path.join(cache, 'new-'));
    try {
      await voice.speak(missing, temp);
      const made = await fs.readdir(temp);
      for (const line of missing) {
        const audio = made.find((f) => f === `${line.id}.mp3` || f === `${line.id}.wav`);
        if (!audio) throw new Error(`No audio was produced for scene "${line.id}"`);
        await fs.rename(path.join(temp, audio), path.join(cache, `${line.hash}${path.extname(audio)}`));
        // Written last: its presence marks a complete recording.
        await fs.rename(path.join(temp, `${line.id}.json`), path.join(cache, `${line.hash}.json`));
      }
    } finally {
      await fs.rm(temp, {recursive: true, force: true});
    }
  }
  const files = await fs.readdir(cache);
  const speech: Record<string, Narration> = {};
  for (const line of lines) {
    const file = path.join(cache, files.find((f) => f.startsWith(line.hash) && !f.endsWith('.json'))!);
    const samples = await samplesOf(file);
    if (!samples.some((s) => Math.abs(s) > 1000)) throw new Error(`The audio for scene "${line.id}" is silent`);
    speech[line.id] = {file, duration: samples.length / RATE, alignment: JSON.parse(await fs.readFile(path.join(cache, `${line.hash}.json`), 'utf8')), reused: !missing.includes(line)};
  }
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
