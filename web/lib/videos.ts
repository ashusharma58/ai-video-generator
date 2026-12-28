import {randomUUID} from 'node:crypto';
import type {ClientSession} from 'mongodb';
import {collections, tx} from './db';
import {record} from './events';
import {conflict, notFound, Problematic} from './http';
import {settlePosting} from './instagram/posting';
import type {JobProblem, JobView, ProjectDoc, VideoDoc, VideoJobDoc, VideoView} from './records';
import {settledStage} from './stage';

/** A claim lapses after this long without a sign of life, and another worker may take over. */
export const LEASE_MS = 60_000;
export const MAX_ATTEMPTS = 3;
const VIDEOS_PER_HOUR = 12;
const lapsed = () => ({leaseUntil: {$lt: new Date()}});

/** Queues the approved version, or finds the work already done or under way. True when it is new. Runs inside the caller's transaction. */
export async function queueVideo(project: ProjectDoc, versionId: string, session: ClientSession): Promise<boolean> {
  const {versions, jobs, videos, projects} = collections();
  const scope = {projectId: project._id, ownerId: project.ownerId};
  const version = await versions.findOne({_id: versionId, ...scope}, {session});
  if (!version?.board) throw notFound();
  if (version.state !== 'approved') throw new Problematic(409, 'not-approved', 'Approve this storyboard first.');
  const running = await jobs.findOne({...scope, active: true}, {session});
  if (running?.versionId === versionId) return false;
  if (running) throw new Problematic(409, 'busy', `The video of version ${running.versionNumber} is still being made. Wait for it, or cancel it first.`);
  if (await videos.countDocuments({...scope, versionId, missing: false}, {session})) return false;
  const recent = await jobs.countDocuments({ownerId: project.ownerId, createdAt: {$gt: new Date(Date.now() - 3_600_000)}}, {session});
  if (recent >= VIDEOS_PER_HOUR) throw new Problematic(429, 'limit', 'You have reached this hour’s limit for making videos. Your work is saved, so try again in a while.');
  const at = new Date();
  await jobs.insertOne({
    _id: randomUUID(), ...scope, versionId, versionNumber: version.number!, state: 'queued', active: true,
    stage: 'preparing', scenesDone: 0, scenesTotal: version.board.scenes.length, attempt: 0, notBefore: at,
    workerId: null, leaseUntil: null, problem: null, createdAt: at, endedAt: null,
  }, {session});
  await projects.updateOne({_id: project._id}, {$set: {stage: 'making', updatedAt: at}}, {session});
  return true;
}

/** Makes the approved version's video again after a failure or a cancellation. */
export async function startVideo(ownerId: string, projectId: string, versionId: string) {
  const made = await tx(async (session) => {
    const project = await collections().projects.findOne({_id: projectId, ownerId}, {session});
    if (!project) throw notFound();
    if (project.approvedVersionId !== versionId) throw conflict('A different version is approved now.');
    return queueVideo(project, versionId, session);
  });
  if (made) record('video.requested', {ownerId, projectId, versionId});
}

export async function cancelVideo(ownerId: string, projectId: string, jobId: string) {
  const ended = await tx(async (session) => {
    const {jobs} = collections();
    const job = await jobs.findOne({_id: jobId, projectId, ownerId}, {session});
    if (!job) throw notFound();
    if (job.state === 'queued') return endJob(job, 'cancelled', null, session);
    // The worker sees this at its next sign of life and stops.
    else if (job.state === 'running') await jobs.updateOne({_id: jobId}, {$set: {state: 'cancel-requested'}}, {session});
    return false;
  });
  if (ended) record('video.cancelled', {ownerId, projectId, jobId});
}

/** False when the job had already ended or passed to another worker. */
export async function endJob(job: VideoJobDoc, state: 'cancelled' | 'failed', problem: JobProblem | null, session: ClientSession): Promise<boolean> {
  const {jobs, projects} = collections();
  const {modifiedCount} = await jobs.updateOne({_id: job._id, state: job.state, workerId: job.workerId, attempt: job.attempt},
    {$set: {state, problem, active: false, workerId: null, leaseUntil: null, endedAt: new Date()}}, {session});
  if (!modifiedCount) return false;
  const stage = state === 'failed' ? 'attention' : await settledStage(job.projectId, session);
  await projects.updateOne({_id: job.projectId}, {$set: {stage, updatedAt: new Date()}}, {session});
  return true;
}

/** Ends jobs that nobody can finish: cancelled ones, and ones whose last allowed attempt died. */
export async function reapJobs(scope: {ownerId?: string; projectId?: string} = {}) {
  const dead = await collections().jobs.find({...scope, active: true, ...lapsed(),
    $or: [{state: 'cancel-requested'}, {state: 'running', attempt: {$gte: MAX_ATTEMPTS}}]}).toArray();
  for (const job of dead) {
    const cancelled = job.state === 'cancel-requested';
    const ended = await tx((session) => (cancelled ? endJob(job, 'cancelled', null, session) : endJob(job, 'failed', {
      code: 'interrupted', retry: true, message: 'Making the video stopped before it finished. Finished parts are kept, so trying again is quicker.',
    }, session)));
    if (ended) record(cancelled ? 'video.cancelled' : 'video.failed', {ownerId: job.ownerId, projectId: job.projectId, versionId: job.versionId, jobId: job._id, code: 'interrupted'});
  }
}

const videoView = (v: VideoDoc): VideoView => ({
  id: v._id, versionId: v.versionId, versionNumber: v.versionNumber, bytes: v.bytes, seconds: v.seconds, voice: v.voice, scenes: v.scenes,
  missing: v.missing, approved: Boolean(v.approvedAt), createdAt: v.createdAt.toISOString(), standInVoice: v.voiceSource === 'stand-in', standInScript: v.script.script === 'stand-in',
});

export async function jobAndVideos(ownerId: string, projectId: string): Promise<{job: JobView | null; videos: VideoView[]}> {
  const {jobs, videos, workers} = collections();
  const [[job], made] = await Promise.all([
    jobs.find({ownerId, projectId}).sort({createdAt: -1}).limit(1).toArray(),
    videos.find({ownerId, projectId}).sort({createdAt: -1}).limit(20).toArray(),
  ]);
  let view: JobView | null = null;
  if (job && job.state !== 'succeeded') {
    const {_id: id, versionId, versionNumber, state, active, stage, scenesDone, scenesTotal, attempt, problem} = job;
    let waiting: JobView['waiting'] = null;
    if (state === 'queued' || (state === 'running' && job.leaseUntil! < new Date())) {
      const alive = await workers.countDocuments({seenAt: {$gt: new Date(Date.now() - LEASE_MS)}});
      waiting = !alive ? 'no-worker' : job.notBefore > new Date() ? 'retry' : 'busy';
    }
    view = {id, versionId, versionNumber, state, active, stage, scenesDone, scenesTotal, attempt, problem, waiting};
  }
  return {job: view, videos: made.map(videoView)};
}

export async function ownedVideo(ownerId: string, projectId: string, videoId: string): Promise<VideoDoc> {
  const video = await collections().videos.findOne({_id: videoId, projectId, ownerId});
  if (!video) throw new Problematic(404, 'not-found', 'This video is not available.');
  return video;
}

/** Records that a file has gone, so that it can be made again instead of failing for ever. */
export async function markMissing(video: VideoDoc) {
  await tx(async (session) => {
    const {videos, projects} = collections();
    const {modifiedCount} = await videos.updateOne({_id: video._id, missing: false}, {$set: {missing: true}}, {session});
    if (modifiedCount) await projects.updateOne({_id: video.projectId}, {$set: {stage: await settledStage(video.projectId, session)}}, {session});
    if (modifiedCount) await settlePosting(video.projectId, session);
  });
}
