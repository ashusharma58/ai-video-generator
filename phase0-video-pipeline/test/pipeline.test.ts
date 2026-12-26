import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {parseStoryboard, type Storyboard} from '../src/contract';
import {applyRevision} from '../src/pipeline/revise';
import {speakable, timeWords, type SceneSpeech} from '../src/speech-text';
import {buildTimeline, FPS, groupCaptions} from '../src/timeline';

const load = (id: string) => JSON.parse(fs.readFileSync(`storyboards/${id}.json`, 'utf8'));
const ids = ['upi', 'interest', 'correlation'];

/** Evenly spaced timing: 0.07 s a character, only for testing the arithmetic. */
function evenSpeech(text: string): SceneSpeech {
  const characters = [...text];
  return {duration: characters.length * 0.07, alignment: {
    characters,
    character_start_times_seconds: characters.map((_, i) => i * 0.07),
    character_end_times_seconds: characters.map((_, i) => (i + 1) * 0.07),
  }};
}
const speechFor = (board: Storyboard) => Object.fromEntries(board.scenes.map((s) => [s.id, evenSpeech(speakable(s).text)]));

test('the sample storyboards are valid and cover all eight motion patterns', () => {
  const used = new Set(ids.flatMap((id) => parseStoryboard(load(id)).scenes.map((s) => s.visual.component)));
  assert.equal(used.size, 8);
});

test('the interest figures shown match the calculation', () => {
  const chart = parseStoryboard(load('interest')).scenes.find((s) => s.id === 'gap')!.visual;
  assert.ok(chart.component === 'chart');
  const years = [0, 5, 10, 15, 20];
  assert.deepEqual(chart.series[0].values, years.map((y) => 10000 * (1 + 0.1 * y)));
  assert.deepEqual(chart.series[1].values, years.map((y) => Math.round(10000 * 1.1 ** y)));
});

test('a storyboard is rejected when a cue, target or link does not exist', () => {
  const broken = (edit: (board: any) => void) => { const board = load('upi'); edit(board); return () => parseStoryboard(board); };
  assert.throws(broken((b) => { b.scenes[1].events[0].on = 'never spoken'; }), /not in the narration/);
  assert.throws(broken((b) => { b.scenes[1].events[0].target = 'ghost'; }), /not possible on "ghost"/);
  assert.throws(broken((b) => { b.scenes[1].visual.links[0].to = 'ghost'; }), /does not join two nodes/);
  assert.throws(broken((b) => { b.scenes[2].events[1].token = undefined; }), /carry a token/);
  assert.throws(broken((b) => { b.scenes[0].script = 'alert(1)'; }), /Unrecognized key/);
});

test('captions keep the written word while the voice says the spoken form', () => {
  const scene = {...parseStoryboard(load('upi')).scenes[1]};
  const {text} = speakable(scene);
  assert.match(text, /U P I app/);
  const words = timeWords(scene, evenSpeech(text));
  const upi = words.find((w) => w.text === 'UPI')!;
  assert.ok(Math.abs(upi.start - text.indexOf('U P I') * 0.07) < 1e-9);
  assert.ok(Math.abs(upi.end - (text.indexOf('U P I') + 5) * 0.07) < 1e-9);
});

test('timing that is missing, reordered or for other words is refused', () => {
  const scene = parseStoryboard(load('upi')).scenes[0];
  const speech = evenSpeech(speakable(scene).text);
  assert.throws(() => timeWords(scene, evenSpeech('Something else')), /does not match/);
  const reversed = structuredClone(speech);
  reversed.alignment.character_start_times_seconds[5] = 0;
  assert.throws(() => timeWords(scene, reversed), /goes backwards/);
  const short = structuredClone(speech);
  short.alignment.character_end_times_seconds.pop();
  assert.throws(() => timeWords(scene, short), /incomplete/);
});

test('every movement starts on the frame its words are spoken', () => {
  for (const id of ids) {
    const board = parseStoryboard(load(id));
    const speech = speechFor(board);
    for (const {scene, cues} of buildTimeline(board, speech).scenes) {
      const words = timeWords(scene, speech[scene.id]);
      scene.events.forEach((event, i) => {
        const at = scene.narration.indexOf(event.on);
        if (event.nth === 1) assert.equal(cues[i].frame, 8 + Math.round(words.findLast((w) => w.offset <= at)!.start * FPS));
      });
    }
  }
});

test('captions stay within two lines and never overlap', () => {
  for (const id of ids) {
    const board = parseStoryboard(load(id));
    for (const scene of buildTimeline(board, speechFor(board)).scenes) {
      const text = scene.captions.flatMap((c) => c.lines.flat()).map((w) => w.text).join(' ');
      assert.equal(text, scene.scene.narration);
      scene.captions.forEach((c, i) => {
        assert.ok(c.lines.length <= 2 && c.lines.every((l) => l.map((w) => w.text).join(' ').length <= 34));
        if (i) assert.ok(c.start >= scene.captions[i - 1].end);
      });
    }
  }
  assert.equal(groupCaptions([{text: 'Hi.', start: 0, end: 5}], 100)[0].end, 19);
});

test('a video outside 60 to 90 seconds is refused', () => {
  const board = parseStoryboard(load('upi'));
  const speech = speechFor(board);
  assert.throws(() => buildTimeline({...board, scenes: board.scenes.slice(0, 3)}, speech), /outside 60–90s/);
});

test('revisions are classified by what they change and leave other scenes alone', () => {
  const expected = {upi: 'visual', interest: 'caption', correlation: 'narration'} as const;
  for (const [id, kind] of Object.entries(expected)) {
    const board = parseStoryboard(load(id));
    const revision = JSON.parse(fs.readFileSync(`revisions/${id}.json`, 'utf8'));
    const result = applyRevision(board, revision);
    assert.ok(result.kinds.includes(kind));
    assert.equal(result.needsStoryApproval, kind === 'narration');
    assert.deepEqual(result.board.scenes.filter((s) => s.id !== revision.scene), board.scenes.filter((s) => s.id !== revision.scene));
  }
  const board = parseStoryboard(load('upi'));
  assert.throws(() => applyRevision(board, {request: '', scene: 'request', set: {}}), /changes nothing/);
});
