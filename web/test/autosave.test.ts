import assert from 'node:assert/strict';
import test, {mock} from 'node:test';
import {Autosaver, type SaveFailure, type SaveState} from '../lib/client/autosave';

type Patch = Record<string, string>;
function setup() {
  const calls: {patch: Patch; finish: (why?: SaveFailure) => Promise<void>}[] = [];
  const states: SaveState[] = [];
  let remembered: Patch | null = null;
  const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  const saver = new Autosaver<Patch>({
    save: (patch) => new Promise((resolve) => calls.push({patch, finish: async (why) => { resolve(why ? {ok: false, why} : {ok: true}); await settle(); }})),
    merge: (a, b) => ({...a, ...b}), onState: (s) => states.push(s), remember: (p) => { remembered = p; },
  });
  return {saver, calls, states, settle, remembered: () => remembered};
}

test.beforeEach(() => mock.timers.enable({apis: ['setTimeout']}));
test.afterEach(() => mock.timers.reset());

test('waits for a pause, then sends the merged edit once', async () => {
  const {saver, calls, states} = setup();
  saver.queue({a: '1'}); mock.timers.tick(900); saver.queue({a: '2', b: 'x'}); mock.timers.tick(900);
  assert.equal(calls.length, 0);
  mock.timers.tick(100);
  assert.deepEqual(calls.map((c) => c.patch), [{a: '2', b: 'x'}]);
  assert.equal(states.at(-1), 'saving');
  await calls[0].finish();
  assert.equal(states.at(-1), 'saved');
});

test('typing during a save is not reported as saved, and is sent next', async () => {
  const {saver, calls, states, remembered} = setup();
  saver.queue({a: '1'}); mock.timers.tick(1000); saver.queue({a: '2'});
  await calls[0].finish();
  assert.equal(states.at(-1), 'unsaved');
  assert.deepEqual(remembered(), {a: '2'});
  mock.timers.tick(1000);
  assert.deepEqual(calls[1].patch, {a: '2'});
});

test('a failed save keeps the text, retries, and lets newer typing win', async () => {
  const {saver, calls, states, remembered} = setup();
  saver.queue({a: '1', b: 'b'}); mock.timers.tick(1000); saver.queue({a: '2'});
  await calls[0].finish('server');
  assert.equal(states.at(-1), 'retrying');
  assert.deepEqual(remembered(), {a: '2', b: 'b'});
  mock.timers.tick(2000);
  assert.deepEqual(calls[1].patch, {a: '2', b: 'b'});
});

test('a conflict stops saving until someone decides', async () => {
  const {saver, calls, states} = setup();
  saver.queue({a: 'mine'}); mock.timers.tick(1000);
  await calls[0].finish('conflict');
  saver.queue({a: 'mine too'}); mock.timers.tick(60_000);
  assert.equal(calls.length, 1);
  assert.equal(states.at(-1), 'conflict');
  void saver.resume();
  assert.deepEqual(calls[1].patch, {a: 'mine too'});
});

test('flush waits for a running save and reports whether everything arrived', async () => {
  const {saver, calls, settle} = setup();
  saver.queue({a: '1'}); mock.timers.tick(1000); saver.queue({a: '2'});
  const done = saver.flush();
  await calls[0].finish(); await settle();
  assert.deepEqual(calls[1].patch, {a: '2'});
  await calls[1].finish('network');
  assert.equal(await done, false);
});
