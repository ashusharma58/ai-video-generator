import assert from 'node:assert/strict';
import test from 'node:test';
import {parseStoryboard, type Storyboard} from '@video/contract';
import {describeChange} from '../lib/story/diff';
import {estimateTimeline, lengthVerdict, secondsOf} from '../lib/story/estimate';
import {rewriteNarration} from '../lib/story/narration';
import {noticesFor, refuse, sceneNamedIn} from '../lib/writer/checks';
import {standInWriter} from '../lib/writer/stand-in';

const idea = (topic: string, notes = '') => ({topic, audience: '', notes});
async function plan(topic: string): Promise<Storyboard> {
  const result = await standInWriter.plan({boardId: 'p-1', idea: idea(topic), voice: 'indian-english-male'});
  assert.ok('board' in result, JSON.stringify(result));
  return result.board;
}
async function revise(board: Storyboard, request: string, sceneId: string | null = null) {
  const result = await standInWriter.revise({board, request, sceneId});
  return 'board' in result ? result.board : result.problem;
}
const swap = (board: Storyboard, id: string, narration: string) => {
  const result = rewriteNarration(board.scenes.find((s) => s.id === id)!, narration);
  return {...result, board: parseStoryboard({...board, scenes: board.scenes.map((s) => (s.id === id ? result.scene : s))})};
};

test('estimated lengths are close to the three measured sample videos', async () => {
  for (const [topic, measured] of [['How UPI works', 77.1], ['compound interest', 77.4], ['correlation', 71.7]] as const) {
    const seconds = secondsOf(estimateTimeline(await plan(topic)).frames);
    assert.ok(Math.abs(seconds - measured) < 3, `${topic}: ${seconds} against ${measured}`);
  }
});

test('any topic gets a valid placeholder of allowed length that says what it is', async () => {
  for (const topic of ['Explain photosynthesis to beginners', 'x', 'one idea '.repeat(200), 'The parts, one at a time, First Next Finally', 'Why?\nsecond line']) {
    const board = await plan(topic);
    const seconds = secondsOf(estimateTimeline(board).frames);
    assert.ok(seconds >= 60 && seconds <= 90, `${seconds}`);
    assert.match(board.scenes[0].narration, /placeholder script/);
    assert.equal(board.provenance.script, 'stand-in');
    assert.equal(board.voice, 'indian-english-male');
  }
});

test('a subject that is too wide gets suggestions, not a storyboard', async () => {
  const result = await standInWriter.plan({boardId: 'p-1', idea: idea('Science'), voice: 'indian-english-female'});
  assert.ok('problem' in result && result.problem.code === 'needs-focus' && result.problem.ideas!.length >= 3);
});

test('movements stay on their words when words around them change', async () => {
  const board = await plan('UPI');
  const {scene, retimed} = swap(board, 'request', 'To begin, your app quickly sends a request to NPCI. Pay thirty rupees to this shop. NPCI passes it on to your own bank. So far, no money has moved.');
  assert.deepEqual(retimed, []);
  const was = board.scenes.find((s) => s.id === 'request')!;
  for (const [i, event] of scene.events.entries()) {
    if (scene.narration.includes(was.events[i].on)) assert.equal(event.on, was.events[i].on);
  }
});

test('a repeated phrase keeps pointing at the same place', async () => {
  const board = await plan('UPI');
  const recap = board.scenes.find((s) => s.id === 'recap')!;
  const {scene} = swap(board, 'recap', `Request, they say. ${recap.narration}`);
  assert.deepEqual([scene.events[0].on, scene.events[0].nth], ['Request', 2]);
});

test('movements whose words are gone are reported, and the storyboard stays valid', async () => {
  const board = await plan('UPI');
  const {retimed} = swap(board, 'recap', 'Everything here has been written again from nothing at all.');
  assert.equal(retimed.length, 4);
  for (const text of ['hello there you', 'the '.repeat(149), 'a a a a a a a a a a a a', '12345 678 90 11']) swap(board, 'credit', text);
});

test('spoken forms are dropped with the word they belong to', async () => {
  const {scene} = swap(await plan('UPI'), 'credit', 'The shop’s bank adds thirty rupees to the account.');
  assert.deepEqual(scene.say, {});
});

test('a request about one scene changes only that scene', async () => {
  const board = await plan('UPI');
  const next = await revise(board, 'Make scene three’s labels larger');
  assert.ok('scenes' in next);
  assert.deepEqual(describeChange(board, next), {summary: 'Changed: scene 3 label size.', changedScenes: ['request'], story: false});
  assert.deepEqual(next.scenes.map((s) => s.narration), board.scenes.map((s) => s.narration));
});

test('pronunciation, spelling and replacement requests are told apart', async () => {
  const board = await plan('UPI');
  for (const [request, expected] of [
    ['Pronounce NPCI as en pee see eye', /pronunciation/], ['Spell PIN as Pin in captions', /caption spelling/],
    ['Replace "thirty rupees" with "$& rupees"', /narration/],
  ] as const) {
    const next = await revise(board, request);
    assert.ok('scenes' in next, request);
    assert.match(describeChange(board, next).summary, expected);
  }
  assert.ok('code' in await revise(board, 'Explain this for a 12-year-old'));
});

test('requests V1 cannot do are explained, and ordinary ones pass', () => {
  assert.equal(refuse('Explain gravity in Hindi')?.code, 'unsupported');
  assert.equal(refuse('गुरुत्वाकर्षण क्या है')?.code, 'unsupported');
  assert.equal(refuse('Why does Hindi have two words for yesterday?'), null);
  assert.equal(refuse('12 × 12 = 144'), null);
  assert.match(noticesFor(idea('A 3 minute video on tides'))[0], /60 to 90 seconds/);
  assert.deepEqual(noticesFor(idea('Why sunlight takes eight minutes to arrive')), []);
  assert.equal(noticesFor(idea('Latest repo rate')).length, 1);
  assert.equal(noticesFor(idea('Latest repo rate', 'RBI notes')).length, 0);
});

test('scene names in a request are found only when they are clear', async () => {
  const board = await plan('UPI');
  assert.equal(sceneNamedIn('fix scene 2', board), 'players');
  assert.equal(sceneNamedIn('fix scene two and scene 4', board), null);
  assert.equal(sceneNamedIn('fix scene 40', board), null);
});

test('only clearly wrong lengths stop approval', () => {
  assert.deepEqual([40, 57, 75, 95, 120].map((s) => lengthVerdict(s).ok), [false, true, true, true, false]);
  assert.equal(lengthVerdict(75).message, '');
});
