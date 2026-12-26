import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test, {after, before} from 'node:test';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import {VoiceServiceError} from '@video/pipeline/voice';
import {LengthError} from '@video/timeline';
import {assetKey, saveAsset, sweepAssets} from '../lib/assets';
import {collections, mongo} from '../lib/db';
import {Problematic} from '../lib/http';
import {createProject, deleteProject, listProjects, projectView, updateProject} from '../lib/projects';
import type {VideoDoc, VideoJobDoc} from '../lib/records';
import {folderStorage, parseRange} from '../lib/storage';
import {approveVersion, copyVersion, runJob, startPlan, startRevision} from '../lib/storyboards';
import {beat, claimJob, confirmCancel, failJob, finishJob, releaseJob} from '../lib/video-queue';
import {cancelVideo, markMissing, ownedVideo, reapJobs, startVideo} from '../lib/videos';
import {diagnose} from '../worker/problems';

let server: MongoMemoryReplSet, media: string;
before(async () => {
  delete process.env.GEMINI_API_KEY;
  media = process.env.MEDIA_DIR = await fs.mkdtemp(path.join(tmpdir(), 'media-'));
  server = await MongoMemoryReplSet.create({replSet: {count: 1, storageEngine: 'wiredTiger'}});
  process.env.MONGODB_URI = server.getUri('test');
});
after(async () => { await mongo().client.close(); await server.stop(); await fs.rm(media, {recursive: true}); });

const fails = (work: Promise<unknown>, status: number) => assert.rejects(work, (e) => e instanceof Problematic && e.status === status);
/** An approved storyboard, whose video is therefore queued. */
async function approved(owner = `user-${randomUUID()}`) {
  const {id} = await createProject(owner);
  await updateProject(owner, id, {rev: 0, idea: {topic: 'How UPI works'}});
  await runJob((await startPlan(owner, id))!);
  const {active} = await projectView(owner, id);
  await approveVersion(owner, id, {versionId: active!.id, rev: active!.rev});
  return {owner, id, versionId: active!.id};
}
/** Claims this project's job, whatever else other tests have left in the queue. */
async function claim(projectId: string, worker = 'w1'): Promise<VideoJobDoc> {
  const {jobs} = collections();
  await jobs.updateMany({projectId: {$ne: projectId}, active: true}, {$set: {active: false, state: 'failed'}});
  const job = await claimJob(worker);
  assert.equal(job?.projectId, projectId);
  return job!;
}
const video = (job: VideoJobDoc): VideoDoc => ({
  _id: randomUUID(), ownerId: job.ownerId, projectId: job.projectId, versionId: job.versionId, versionNumber: job.versionNumber, jobId: job._id,
  file: assetKey(job, 'videos/x/video.mp4'), timeline: '', sha256: '', bytes: 1, seconds: 70, voice: 'indian-english-female', voiceSource: 'stand-in', voiceKey: 'k',
  script: {script: 'stand-in'}, scenes: [], checks: {}, missing: false, createdAt: new Date(),
});
const lapse = (job: VideoJobDoc) => collections().jobs.updateOne({_id: job._id}, {$set: {leaseUntil: new Date(0)}});

test('approving starts exactly one job, however often it is asked for', async () => {
  const {owner, id, versionId} = await approved();
  await Promise.all([1, 2, 3, 4].map(() => startVideo(owner, id, versionId)));
  assert.equal(await collections().jobs.countDocuments({projectId: id}), 1);
  const view = await projectView(owner, id);
  assert.deepEqual([view.stage, view.job!.state, view.job!.waiting], ['making', 'queued', 'no-worker']);
  const job = await claim(id);
  assert.equal(await claimJob('w2'), null);
  assert.equal(await finishJob(job, video(job)), true);
  await startVideo(owner, id, versionId);
  const done = await projectView(owner, id);
  assert.deepEqual([done.stage, done.job, done.videos.length], ['ready', null, 1]);
  assert.deepEqual((await listProjects(owner, 'ready')).cards.map((c) => c.videoId), [done.videos[0].id]);
});

test('a worker that died is replaced, and cannot come back to change the job', async () => {
  const {owner, id} = await approved();
  const dead = await claim(id);
  await lapse(dead);
  const next = await claim(id, 'w2');
  assert.equal(next.attempt, 2);
  assert.equal(await beat(dead), 'stop');
  assert.equal(await finishJob(dead, video(dead)), false);
  await failJob(dead, diagnose(new Error('x')).problem, false);
  assert.equal((await projectView(owner, id)).job!.state, 'running');
  assert.equal(await finishJob(next, video(next)), true);
  assert.equal((await projectView(owner, id)).videos.length, 1);
});

test('attempts are limited, and trying again afterwards is possible', async () => {
  const {owner, id, versionId} = await approved();
  for (let i = 0; i < 3; i++) await lapse(await claim(id));
  assert.equal(await claimJob('w1'), null);
  await reapJobs();
  const view = await projectView(owner, id);
  assert.deepEqual([view.stage, view.job!.problem!.code], ['attention', 'interrupted']);
  await startVideo(owner, id, versionId);
  assert.equal((await projectView(owner, id)).job!.state, 'queued');
});

test('a passing fault is retried later, and a lasting one is not', async () => {
  const {owner, id, versionId} = await approved();
  const busy = diagnose(new VoiceServiceError('busy', 429)), refused = diagnose(new VoiceServiceError('no', 401)), long = diagnose(new LengthError(93.4));
  assert.deepEqual([busy.transient, refused.transient, long.transient, long.problem.retry], [true, false, false, false]);
  assert.match(long.problem.message, /93.4 seconds.*Trim/);
  await failJob(await claim(id), busy.problem, busy.transient);
  assert.equal(await claimJob('w1'), null);
  assert.equal((await projectView(owner, id)).job!.state, 'queued');
  await collections().jobs.updateOne({projectId: id}, {$set: {notBefore: new Date(0)}});
  await failJob(await claim(id), refused.problem, refused.transient);
  assert.equal((await projectView(owner, id)).job!.problem!.code, 'voice-setup');
  await startVideo(owner, id, versionId);
});

test('cancelling works before, during and after a worker has died', async () => {
  const {owner, id, versionId} = await approved();
  const cancel = async () => cancelVideo(owner, id, (await projectView(owner, id)).job!.id);
  await cancel();
  assert.deepEqual([(await projectView(owner, id)).stage, (await projectView(owner, id)).job!.state], ['approved', 'cancelled']);

  await startVideo(owner, id, versionId);
  const job = await claim(id);
  await cancel();
  assert.equal(await beat(job), 'stop');
  assert.equal(await finishJob(job, video(job)), false);
  await confirmCancel(job);
  assert.equal((await projectView(owner, id)).job!.state, 'cancelled');

  await startVideo(owner, id, versionId);
  const dead = await claim(id);
  await cancel();
  await lapse(dead);
  assert.equal((await projectView(owner, id)).job!.state, 'cancelled');
  assert.equal((await projectView(owner, id)).videos.length, 0);
});

test('a worker shutting down hands its job back without using an attempt', async () => {
  const {id} = await approved();
  await releaseJob(await claim(id));
  assert.equal((await claim(id)).attempt, 1);
});

test('editing during a job makes a draft, and the job keeps its own input', async () => {
  const {owner, id, versionId} = await approved();
  const job = await claim(id);
  await copyVersion(owner, id, versionId);
  const draft = (await projectView(owner, id)).active!;
  await fails(approveVersion(owner, id, {versionId: draft.id, rev: draft.rev}), 409);
  assert.equal(job.versionId, versionId);
  await finishJob(job, video(job));
  const view = await projectView(owner, id);
  assert.deepEqual([view.stage, view.videos[0].versionId], ['review', versionId]);
  await approveVersion(owner, id, {versionId: draft.id, rev: draft.rev});
  assert.equal((await projectView(owner, id)).videos.length, 1, 'the last video stays while the next is made');
});

test('from the video, a picture change goes ahead and a spoken change waits for approval', async () => {
  const {owner, id} = await approved();
  const first = await claim(id);
  await finishJob(first, video(first));
  const ask = async (request: string) => {
    const {active} = await projectView(owner, id);
    await runJob((await startRevision(owner, id, {versionId: active!.id, rev: active!.rev, request, sceneId: null, fromVideo: true}))!);
    return projectView(owner, id);
  };
  const picture = await ask('Make the labels larger');
  assert.deepEqual([picture.active!.state, picture.active!.number, picture.job!.versionNumber], ['approved', 2, 2]);
  const second = await claim(id);
  await finishJob(second, video(second));
  const spoken = await ask('Pronounce UPI as you pee eye');
  assert.deepEqual([spoken.active!.state, spoken.job, spoken.stage], ['review-ready', null, 'review']);
});

test('from the video, a changed narrator also waits for approval', async () => {
  const {owner, id} = await approved();
  const job = await claim(id);
  await finishJob(job, video(job));
  const {rev, active} = await projectView(owner, id);
  await updateProject(owner, id, {rev, voice: 'indian-english-male'});
  await runJob((await startRevision(owner, id, {versionId: active!.id, rev: active!.rev, request: 'Make the labels larger', sceneId: null, fromVideo: true}))!);
  assert.equal((await projectView(owner, id)).active!.state, 'review-ready');
});

test('videos and jobs are closed to everyone else', async () => {
  const {owner, id, versionId} = await approved();
  const job = await claim(id), made = video(job), other = await approved();
  await finishJob(job, made);
  await fails(ownedVideo('ravi', id, made._id), 404);
  await fails(ownedVideo(other.owner, other.id, made._id), 404);
  await fails(startVideo('ravi', id, versionId), 404);
  await fails(cancelVideo('ravi', id, job._id), 404);
  await fails(cancelVideo(other.owner, other.id, job._id), 404);
  assert.equal((await ownedVideo(owner, id, made._id))._id, made._id);
});

test('a video whose file is gone can be made again', async () => {
  const {owner, id, versionId} = await approved();
  const job = await claim(id), made = video(job);
  await finishJob(job, made);
  await markMissing(made);
  assert.equal((await projectView(owner, id)).stage, 'approved');
  await startVideo(owner, id, versionId);
  assert.equal((await projectView(owner, id)).job!.state, 'queued');
});

test('deleting a project removes its files, including one that arrives late', async () => {
  const {owner, id} = await approved();
  const job = await claim(id), file = path.join(media, 'source');
  await fs.writeFile(file, 'video');
  assert.equal(await saveAsset(job, 'videos/x/video.mp4', file, 'video/mp4'), true);
  const stored = path.join(media, owner, id, 'videos/x/video.mp4');
  await fs.access(stored);
  await deleteProject(owner, id);
  await assert.rejects(fs.access(stored));
  assert.equal(await saveAsset(job, 'clips/late.mp4', file, 'video/mp4'), false);
  await assert.rejects(fs.access(path.join(media, owner, id, 'clips/late.mp4')));
  assert.equal(await beat(job), 'stop');
  assert.equal(await finishJob(job, video(job)), false);
  await sweepAssets();
  const {assets, jobs, videos} = collections();
  assert.deepEqual([await assets.countDocuments({projectId: id}), await jobs.countDocuments({projectId: id}), await videos.countDocuments({projectId: id})], [0, 0, 0]);
});

test('files are served whole, in parts, or not at all', async () => {
  assert.deepEqual(parseRange('bytes=0-', 10), {start: 0, end: 9});
  assert.deepEqual(parseRange('bytes=-3', 10), {start: 7, end: 9});
  assert.deepEqual(parseRange('bytes=4-99', 10), {start: 4, end: 9});
  assert.equal(parseRange('bytes=10-', 10), 'unsatisfiable');
  assert.equal(parseRange('bytes=1-2,4-5', 10), null);
  const store = folderStorage(media), source = path.join(media, 'ten');
  await fs.writeFile(source, '0123456789');
  await store.put('a/b.mp4', source, 'video/mp4');
  const part = (await store.serve('a/b.mp4', {range: 'bytes=2-4', type: 'video/mp4', downloadAs: 'x.mp4'}))!;
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 2-4/10', '234']);
  assert.match(part.headers.get('content-disposition')!, /attachment; filename="x.mp4"/);
  assert.equal((await (await store.serve('a/b.mp4', {range: null, type: 'video/mp4'}))!.text()).length, 10);
  assert.equal(await store.serve('a/none.mp4', {range: null, type: 'video/mp4'}), null);
  assert.equal(await store.fetch('a/none.mp4', path.join(media, 'copy')), false);
});
