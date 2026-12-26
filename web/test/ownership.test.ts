import assert from 'node:assert/strict';
import test, {after, before} from 'node:test';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import {parseStoryboard} from '@video/contract';
import {collections, mongo} from '../lib/db';
import {Problematic} from '../lib/http';
import {brainstorm, createProject, deleteProject, ideaMessages, listProjects, projectView, updateProject} from '../lib/projects';
import {approveVersion, copyVersion, editNarration, runJob, startPlan, startRevision} from '../lib/storyboards';

let server: MongoMemoryReplSet;
before(async () => {
  delete process.env.GEMINI_API_KEY;
  server = await MongoMemoryReplSet.create({replSet: {count: 1, storageEngine: 'wiredTiger'}});
  process.env.MONGODB_URI = server.getUri('test');
});
after(async () => { await mongo().client.close(); await server.stop(); });

const fails = (work: Promise<unknown>, status: number) => assert.rejects(work, (e) => e instanceof Problematic && e.status === status);
async function withBoard(owner: string, topic = 'How UPI works') {
  const {id} = await createProject(owner);
  await updateProject(owner, id, {rev: 0, idea: {topic}});
  await runJob((await startPlan(owner, id))!);
  return {id, view: await projectView(owner, id)};
}

test('another user’s project is indistinguishable from one that does not exist', async () => {
  const {id, view} = await withBoard('asha');
  const pin = {versionId: view.active!.id, rev: view.active!.rev};
  for (const target of [id, 'missing']) {
    await fails(projectView('ravi', target), 404);
    await fails(updateProject('ravi', target, {rev: 1, title: 'Mine now'}), 404);
    await fails(startPlan('ravi', target), 404);
    await fails(startRevision('ravi', target, {...pin, request: 'larger labels', sceneId: null}), 404);
    await fails(editNarration('ravi', target, {...pin, narration: {hook: 'Something else entirely.'}}), 404);
    await fails(approveVersion('ravi', target, pin), 404);
    await fails(copyVersion('ravi', target, pin.versionId), 404);
    await fails(brainstorm('ravi', target, 'hello'), 404);
    await fails(ideaMessages('ravi', target), 404);
    await fails(deleteProject('ravi', target), 404);
  }
  // Holding a real project of one's own does not open a colleague's version.
  const own = await withBoard('ravi');
  await fails(copyVersion('ravi', own.id, pin.versionId), 404);
  await fails(approveVersion('ravi', own.id, pin), 404);
  assert.deepEqual((await listProjects('ravi', 'all')).cards.map((c) => c.id), [own.id]);
  assert.equal((await projectView('asha', id)).title, view.title);
});

test('a save based on old content is refused', async () => {
  const {id} = await createProject('asha');
  await updateProject('asha', id, {rev: 0, idea: {topic: 'first'}});
  await fails(updateProject('asha', id, {rev: 0, idea: {topic: 'second'}}), 409);
  assert.equal((await projectView('asha', id)).idea.topic, 'first');
});

test('approval pins the version, and later edits happen on a new one', async () => {
  const {id, view} = await withBoard('asha');
  const first = view.active!;
  await editNarration('asha', id, {versionId: first.id, rev: 0, narration: {recap: 'So it is four moves. Request. Debit. Credit. Confirm.'}});
  await fails(approveVersion('asha', id, {versionId: first.id, rev: 0}), 409);
  await approveVersion('asha', id, {versionId: first.id, rev: 1});
  await fails(approveVersion('asha', id, {versionId: first.id, rev: 1}), 409);
  await fails(editNarration('asha', id, {versionId: first.id, rev: 1, narration: {hook: 'Changed after approval.'}}), 409);

  const project = await projectView('asha', id);
  await updateProject('asha', id, {rev: project.rev, voice: 'indian-english-male'});
  assert.equal((await projectView('asha', id)).active!.board.voice, 'indian-english-female');

  await copyVersion('asha', id, first.id);
  const next = await projectView('asha', id);
  assert.deepEqual([next.active!.number, next.active!.state, next.active!.board.voice], [2, 'review-ready', 'indian-english-male']);
  assert.equal(next.approvedVersionId, first.id);
  const pinned = await collections().versions.findOne({_id: first.id});
  assert.equal(pinned!.state, 'approved');
  assert.match(pinned!.board!.scenes.find((s) => s.id === 'recap')!.narration, /^So it is four moves/);
});

test('double clicks start one job', async () => {
  const {id} = await createProject('asha');
  await updateProject('asha', id, {rev: 0, idea: {topic: 'How UPI works'}});
  const jobs = (await Promise.all([1, 2, 3, 4].map(() => startPlan('asha', id)))).filter(Boolean);
  assert.equal(jobs.length, 1);
  await Promise.all([runJob(jobs[0]!), runJob(jobs[0]!)]);
  assert.equal((await projectView('asha', id)).history.length, 1);
});

test('a revision makes a new version and the old one can be restored', async () => {
  const {id, view} = await withBoard('asha');
  const source = view.active!;
  await runJob((await startRevision('asha', id, {versionId: source.id, rev: source.rev, request: 'Make the labels larger', sceneId: 'debit'}))!);
  const revised = await projectView('asha', id);
  assert.deepEqual([revised.active!.number, revised.active!.changedScenes], [2, ['debit']]);
  assert.equal(revised.history.at(-1)!.state, 'superseded');
  await copyVersion('asha', id, source.id);
  const restored = await projectView('asha', id);
  assert.equal(restored.active!.number, 3);
  assert.deepEqual(restored.active!.board, source.board);
});

test('a revision never overwrites edits made while it was being written', async () => {
  const {id, view} = await withBoard('asha');
  const source = view.active!;
  const job = (await startRevision('asha', id, {versionId: source.id, rev: 0, request: 'larger labels', sceneId: null}))!;
  await fails(editNarration('asha', id, {versionId: source.id, rev: 0, narration: {hook: 'Edited at the same time.'}}), 409);
  await collections().versions.updateOne({_id: source.id}, {$inc: {rev: 1}});
  await runJob(job);
  const after = await projectView('asha', id);
  assert.equal(after.problem!.code, 'stale');
  assert.equal(after.active!.id, source.id);
});

test('work that died is reported, and can be tried again', async () => {
  const {id} = await createProject('asha');
  await updateProject('asha', id, {rev: 0, idea: {topic: 'How UPI works'}});
  const job = (await startPlan('asha', id))!;
  await collections().versions.updateOne({_id: job}, {$set: {createdAt: new Date(Date.now() - 10 * 60_000)}});
  const [card] = (await listProjects('asha', 'attention')).cards;
  assert.equal(card.id, id);
  assert.equal((await projectView('asha', id)).problem!.code, 'interrupted');
  await runJob((await startPlan('asha', id))!);
  assert.equal((await projectView('asha', id)).stage, 'review');
});

test('deleting a project removes everything, even while it is being written', async () => {
  const {id} = await createProject('asha');
  await updateProject('asha', id, {rev: 0, idea: {topic: 'How UPI works'}});
  await brainstorm('asha', id, 'I teach astronomy');
  const job = (await startPlan('asha', id))!;
  await deleteProject('asha', id);
  await runJob(job);
  const {projects, versions, messages} = collections();
  assert.deepEqual([await projects.countDocuments({_id: id}), await versions.countDocuments({projectId: id}), await messages.countDocuments({projectId: id})], [0, 0, 0]);
});

test('a voice choice is remembered per person', async () => {
  const {id} = await createProject('meera');
  await updateProject('meera', id, {rev: 0, voice: 'indian-english-male'});
  assert.equal((await projectView('meera', (await createProject('meera')).id)).voice, 'indian-english-male');
  assert.equal((await projectView('kabir', (await createProject('kabir')).id)).voice, 'indian-english-female');
});

test('lists page through every project once', async () => {
  const made = [];
  for (let i = 0; i < 27; i++) made.push((await createProject('pager')).id);
  const first = await listProjects('pager', 'all'), second = await listProjects('pager', 'all', first.next!);
  assert.equal(second.next, null);
  assert.deepEqual(new Set([...first.cards, ...second.cards].map((c) => c.id)), new Set(made));
  assert.equal(first.cards.length + second.cards.length, 27);
});

test('writing requests have an hourly ceiling', async () => {
  const {id} = await withBoard('busy');
  for (let i = 0; i < 39; i++) await brainstorm('busy', id, `idea ${i}`);
  await fails(brainstorm('busy', id, 'one more'), 429);
  await fails(startPlan('busy', id), 429);
});

test('stored storyboards always satisfy the shared contract', async () => {
  for (const v of await collections().versions.find({board: {$ne: null}}).toArray()) parseStoryboard(v.board);
});
