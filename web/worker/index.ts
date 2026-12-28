/**
 * Makes approved storyboards into videos, and sends Instagram posts. Run it beside the app with `npm run worker`.
 * Jobs live in the database, so it can be stopped, restarted or run more than once at any time.
 */
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import {hostname} from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {promisify} from 'node:util';
import type {VoiceSource} from '@video/pipeline/voice';
import {sweepAssets} from '../lib/assets';
import {collections, mongo, ready} from '../lib/db';
import {record} from '../lib/events';
import type {VideoJobDoc} from '../lib/records';
import {storage} from '../lib/storage';
import {beat, claimJob, confirmCancel, failJob, finishJob, releaseJob} from '../lib/video-queue';
import {reapJobs} from '../lib/videos';
import {makeVideo} from './make';
import {diagnose} from './problems';
import {publishLoop} from './publisher';
import {prepareSamples} from './samples';

const exec = promisify(execFile);
const LOOK_EVERY_MS = 2_000, BEAT_MS = 10_000, TIDY_MS = 30_000;
const workerId = `${hostname()}-${process.pid}-${Date.now()}`;
const closing = new AbortController();

/** ElevenLabs once it is fully set up, and the labelled stand-in until then. Never a silent mixture. */
async function chooseVoice(): Promise<VoiceSource> {
  const names = ['ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_FEMALE', 'ELEVENLABS_VOICE_MALE'], missing = names.filter((n) => !process.env[n]);
  if (!missing.length) return 'elevenlabs';
  if (missing.length < names.length) throw new Error(`ElevenLabs is only partly set up. Missing: ${missing.join(', ')}`);
  const home = path.resolve('.data/voice');
  process.env.STANDIN_PYTHON ||= path.join(home, process.platform === 'win32' ? 'python/Scripts/python.exe' : 'python/bin/python');
  process.env.STANDIN_MODELS ||= path.join(home, 'models');
  await Promise.all([process.env.STANDIN_PYTHON, path.join(process.env.STANDIN_MODELS, 'kokoro-v1.0.onnx'), path.join(process.env.STANDIN_MODELS, 'voices-v1.0.bin')]
    .map((file) => fs.access(file))).catch(() => { throw new Error('The stand-in voice is not installed. Run: npm run voice'); });
  return 'stand-in';
}

async function work(job: VideoJobDoc, source: VoiceSource) {
  const started = Date.now(), log = (text: string) => console.log(`[video ${job._id.slice(0, 8)}] ${text}`);
  const stop = new AbortController(), signal = AbortSignal.any([stop.signal, closing.signal]);
  const ids = {ownerId: job.ownerId, projectId: job.projectId, versionId: job.versionId, jobId: job._id};
  let stage = '', failures = 0;
  const report = async (progress: Parameters<typeof beat>[1] = {}) => {
    if (progress.stage) { log(stage = progress.stage); record('video.stage', {...ids, code: stage}); }
    if (await beat(job, progress) === 'stop') stop.abort();
    failures = 0;
  };
  // Without contact for this long the claim may have passed to someone else.
  const timer = setInterval(() => { report().catch(() => { if (++failures >= 4) stop.abort(); }); }, BEAT_MS);
  log(`version ${job.versionNumber}, attempt ${job.attempt}`);
  try {
    const video = await makeVideo(job, source, report, signal);
    if (await finishJob(job, video)) {
      log(`ready: ${video.seconds.toFixed(1)}s of video in ${Math.round((Date.now() - started) / 1000)}s`);
      record('video.ready', {...ids, videoId: video._id});
    } else if (await confirmCancel(job)) record('video.cancelled', ids);
  } catch (error) {
    if (closing.signal.aborted) { await releaseJob(job); log('handed back'); }
    else if (stop.signal.aborted) { if (await confirmCancel(job)) record('video.cancelled', ids); log('stopped'); }
    else {
      const {problem, transient} = diagnose(error);
      // A command that fails quotes its input, which can hold the creator's words. Its first line is enough.
      log(`failed while ${stage}: ${problem.code}: ${String((error as Error).message).split('\n')[0].slice(0, 200)}`);
      if (await failJob(job, problem, transient)) record('video.failed', {...ids, code: problem.code});
    }
  } finally {
    clearInterval(timer);
  }
}

async function main() {
  const source = await chooseVoice();
  await Promise.all(['ffmpeg', 'ffprobe'].map((tool) => exec(tool, ['-version']).catch(() => { throw new Error('ffmpeg is not installed. See web/README.md.'); })));
  storage();
  await ready();
  const seen = () => collections().workers.updateOne({_id: workerId}, {$set: {seenAt: new Date()}}, {upsert: true}).catch(() => {});
  await seen();
  const alive = setInterval(seen, BEAT_MS);
  for (const name of ['SIGINT', 'SIGTERM'] as const) process.once(name, () => closing.abort());
  console.log(`Ready to make videos with ${source === 'elevenlabs' ? 'ElevenLabs' : 'the stand-in voice'}. Press Ctrl+C to stop.`);
  const publishing = publishLoop(closing.signal);

  let tidied = 0;
  while (!closing.signal.aborted) {
    try {
      if (Date.now() - tidied > TIDY_MS) { tidied = Date.now(); await reapJobs(); await sweepAssets(); await prepareSamples(source, closing.signal); }
      const job = await claimJob(workerId);
      if (job) { await work(job, source); continue; }
    } catch (error) {
      console.error(`[worker] ${(error as Error).name}: ${(error as Error).message.split('\n')[0]}`);
    }
    await wait(LOOK_EVERY_MS, undefined, {signal: closing.signal}).catch(() => {});
  }
  await publishing;
  clearInterval(alive);
  await collections().workers.deleteOne({_id: workerId});
}

try {
  await main();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await mongo().client.close();
}
