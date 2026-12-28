import {collections, tx} from './db';
import type {JobProblem, VideoDoc, VideoJobDoc} from './records';
import {settledStage} from './stage';
import {endJob, LEASE_MS, MAX_ATTEMPTS} from './videos';

// The worker's side of a video job. Every write names the worker and attempt, so a worker
// that lost its claim can never change a job that someone else has taken over.
const held = (job: VideoJobDoc) => ({_id: job._id, workerId: job.workerId, attempt: job.attempt});
const RETRY_AFTER_MS = [15_000, 60_000];

export async function claimJob(workerId: string): Promise<VideoJobDoc | null> {
  const at = new Date();
  return collections().jobs.findOneAndUpdate(
    {active: true, $or: [{state: 'queued', notBefore: {$lte: at}}, {state: 'running', leaseUntil: {$lt: at}, attempt: {$lt: MAX_ATTEMPTS}}]},
    {$set: {state: 'running', workerId, leaseUntil: new Date(at.getTime() + LEASE_MS), stage: 'preparing'}, $inc: {attempt: 1}},
    {sort: {createdAt: 1}, returnDocument: 'after'},
  );
}

/** Keeps the claim and says whether to carry on. */
export async function beat(job: VideoJobDoc, progress: Partial<Pick<VideoJobDoc, 'stage' | 'scenesDone' | 'scenesTotal'>> = {}): Promise<'go-on' | 'stop'> {
  const {matchedCount} = await collections().jobs.updateOne({...held(job), state: 'running'},
    {$set: {...progress, leaseUntil: new Date(Date.now() + LEASE_MS)}});
  return matchedCount ? 'go-on' : 'stop';
}

/** Offers the video, unless the job was cancelled, deleted or taken over meanwhile. */
export async function finishJob(job: VideoJobDoc, video: VideoDoc): Promise<boolean> {
  return tx(async (session) => {
    const {jobs, videos, projects} = collections();
    const {modifiedCount} = await jobs.updateOne({...held(job), state: 'running'},
      {$set: {state: 'succeeded', active: false, problem: null, workerId: null, leaseUntil: null, endedAt: new Date()}}, {session});
    if (!modifiedCount) return false;
    await videos.insertOne(video, {session});
    await projects.updateOne({_id: job.projectId}, {$set: {latestVideoId: video._id, updatedAt: new Date()}}, {session});
    await projects.updateOne({_id: job.projectId}, {$set: {stage: await settledStage(job.projectId, session)}}, {session});
    return true;
  });
}

/** Tries again later when that could help, within limits. Otherwise the job fails with its reason, and this returns true. */
export async function failJob(job: VideoJobDoc, problem: JobProblem, transient: boolean): Promise<boolean> {
  if (transient && job.attempt < MAX_ATTEMPTS) {
    await collections().jobs.updateOne({...held(job), state: 'running'},
      {$set: {state: 'queued', workerId: null, leaseUntil: null, notBefore: new Date(Date.now() + RETRY_AFTER_MS[job.attempt - 1])}});
    return false;
  }
  return tx((session) => endJob({...job, state: 'running'}, 'failed', problem, session));
}

/** After a stop: confirms a cancellation. Anything else that stopped the work has already been recorded. */
export const confirmCancel = (job: VideoJobDoc) => tx((session) => endJob({...job, state: 'cancel-requested'}, 'cancelled', null, session));

/** Hands an unfinished job back when a worker is shut down, without using up an attempt. */
export async function releaseJob(job: VideoJobDoc) {
  await collections().jobs.updateOne({...held(job), state: 'running'}, {$set: {state: 'queued', workerId: null, leaseUntil: null}, $inc: {attempt: -1}});
}
