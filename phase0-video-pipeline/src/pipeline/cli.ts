import fs from 'node:fs/promises';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {parseStoryboard, type Storyboard} from '../contract';
import {buildTimeline} from '../timeline';
import {checkOutput} from './check';
import {interpretRevision, planStoryboard} from './plan';
import {openStudio, renderVideo} from './render';
import {applyRevision, type Revision} from './revise';
import {narrate, writeTrack, type VoiceSource} from './voice';

const usage = `Commands:
  plan    --id ID --topic TEXT [--notes FILE] [--narrator indian-english-female|indian-english-male]
  stills  --board FILE [--voice stand-in|elevenlabs]
  make    --board FILE --out NAME [--voice stand-in|elevenlabs] [--narrator ...]
  revise  --from NAME --out NAME (--revision FILE | --scene ID --request TEXT) [--approve-story]`;

const {positionals: [command], values: args} = parseArgs({allowPositionals: true, options: {
  id: {type: 'string'}, topic: {type: 'string'}, notes: {type: 'string'}, board: {type: 'string'}, out: {type: 'string'}, from: {type: 'string'},
  voice: {type: 'string', default: 'stand-in'}, narrator: {type: 'string'}, revision: {type: 'string'}, scene: {type: 'string'}, request: {type: 'string'},
  'approve-story': {type: 'boolean', default: false},
}});
const need = (name: keyof typeof args): string => {
  const value = args[name];
  if (typeof value !== 'string' || !value) throw new Error(`--${name} is required\n\n${usage}`);
  return value;
};
const readJson = async (file: string) => JSON.parse(await fs.readFile(file, 'utf8'));
const writeJson = (file: string, value: unknown) => fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
const SPEECH = 'runs/cache/speech', SCENES = 'runs/cache/scenes';

function voiceSource(value: string): VoiceSource {
  if (value !== 'stand-in' && value !== 'elevenlabs') throw new Error(`Unknown voice source "${value}"`);
  return value;
}

/** The on-screen note: discloses AI narration, and marks anything that is only a stand-in. */
function footnote(board: Storyboard, voice: VoiceSource) {
  const standIns = [board.provenance.script === 'stand-in' && 'script', voice === 'stand-in' && 'voice'].filter(Boolean);
  return standIns.length ? `Draft: stand-in ${standIns.join(' and ')}` : 'AI-generated narration';
}

async function make(board: Storyboard, name: string, voice: VoiceSource, revision?: object) {
  const dir = path.join('runs', name);
  await fs.mkdir('runs', {recursive: true});
  await fs.mkdir(dir); // Fails if it exists: finished versions are never overwritten.
  const started = performance.now();
  const {speech, voiceKey} = await narrate(board, voice, SPEECH);
  const narrated = performance.now();
  const timeline = buildTimeline(board, speech);
  const track = path.join(dir, 'narration.wav'), partial = path.join(dir, 'unchecked.mp4');
  await writeTrack(board.scenes.map((s) => speech[s.id]), timeline.speechOffsets, timeline.frames / 30, track);
  const timed = performance.now();
  const rendering = await renderVideo(timeline.scenes, footnote(board, voice), track, SCENES, partial);
  const rendered = performance.now();
  const check = await checkOutput(partial, timeline);
  const seconds = (from: number, to: number) => Math.round((to - from) / 100) / 10;
  await writeJson(path.join(dir, 'storyboard.json'), board);
  await writeJson(path.join(dir, 'timeline.json'), timeline);
  const report = {
    name, voice, voiceKey, script: board.provenance, revision, ...check,
    narration: {recorded: Object.keys(speech).filter((id) => !speech[id].reused), reused: Object.values(speech).filter((s) => s.reused).length},
    rendering,
    elapsedSeconds: {narration: seconds(started, narrated), timing: seconds(narrated, timed), rendering: seconds(timed, rendered), total: seconds(started, performance.now())},
  };
  await writeJson(path.join(dir, 'report.json'), report);
  if (!check.passed) throw new Error(`The video failed its checks. See ${dir}/report.json`);
  await fs.rename(partial, path.join(dir, 'video.mp4'));
  console.log(JSON.stringify(report, null, 2));
}

async function stills(board: Storyboard, voice: VoiceSource) {
  const {speech} = await narrate(board, voice, SPEECH);
  const timeline = buildTimeline(board, speech);
  const dir = path.join('runs/stills', board.id);
  await fs.mkdir(dir, {recursive: true});
  const studio = await openStudio();
  try {
    for (const [i, timed] of timeline.scenes.entries()) {
      const settled = Math.min(timed.frames - 10, Math.max(20, ...timed.cues.map((c) => c.frame + c.frames)));
      await studio.still(timed, footnote(board, voice), settled, path.join(dir, `${i + 1}-${timed.scene.id}.jpg`));
    }
  } finally {
    await studio.close();
  }
  console.log(`${(timeline.frames / 30).toFixed(1)}s, stills in ${dir}`);
}

async function main() {
  const narrator = args.narrator as Storyboard['voice'] | undefined;
  switch (command) {
    case 'plan': {
      const id = need('id');
      const board = await planStoryboard(id, need('topic'), args.notes ? await fs.readFile(args.notes, 'utf8') : '', narrator ?? 'indian-english-female');
      await writeJson(`storyboards/${id}.json`, board);
      return console.log(`Read storyboards/${id}.json and check its facts before running make.`);
    }
    case 'stills':
    case 'make': {
      const raw = await readJson(need('board'));
      const board = parseStoryboard(narrator ? {...raw, voice: narrator} : raw);
      const voice = voiceSource(args.voice);
      return command === 'stills' ? stills(board, voice) : make(board, need('out'), voice);
    }
    case 'revise': {
      const from = path.join('runs', need('from'));
      const board = parseStoryboard(await readJson(path.join(from, 'storyboard.json')));
      const previous = await readJson(path.join(from, 'report.json'));
      const revision: Revision = args.revision ? await readJson(args.revision) : await interpretRevision(board, need('scene'), need('request'));
      const result = applyRevision(board, revision);
      if (result.needsStoryApproval && !args['approve-story']) throw new Error(`This changes what is spoken. Review it, then add --approve-story:\n${JSON.stringify(revision.set, null, 2)}`);
      return make(result.board, need('out'), voiceSource(previous.voice), {from: args.from, request: revision.request, scene: revision.scene, kinds: result.kinds});
    }
    default:
      throw new Error(usage);
  }
}

await main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
