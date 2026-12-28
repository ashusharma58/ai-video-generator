/** Stands in for the video worker: finishes a project's queued video with a given file. Only for the tests' own database. */
import {randomUUID} from 'node:crypto';
import {stat} from 'node:fs/promises';
import {assetKey, saveAsset} from '../lib/assets';
import {collections, mongo} from '../lib/db';
import {claimJob, finishJob} from '../lib/video-queue';

const [projectId, file, seconds] = process.argv.slice(2);
await collections().jobs.updateMany({projectId: {$ne: projectId}, active: true}, {$set: {active: false, state: 'failed'}});
const job = (await claimJob('e2e'))!, id = randomUUID(), name = `videos/${id}/video.mp4`;
const board = (await collections().versions.findOne({_id: job.versionId}))!.board!;
await saveAsset(job, name, file, 'video/mp4');
await finishJob(job, {
  _id: id, ownerId: job.ownerId, projectId, versionId: job.versionId, versionNumber: job.versionNumber, jobId: job._id, file: assetKey(job, name), timeline: '', sha256: '',
  bytes: (await stat(file)).size, seconds: Number(seconds), voice: board.voice, voiceSource: 'stand-in', voiceKey: 'e2e', script: board.provenance,
  scenes: board.scenes.map((s, i) => ({id: s.id, title: s.title, start: i * Number(seconds) / board.scenes.length})), checks: {}, missing: false, createdAt: new Date(),
});
// The practice accounts are free again, whoever connected them in an earlier run.
await collections().connections.deleteMany({});
await mongo().client.close();
