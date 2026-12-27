import {createHash, randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pipeline} from 'node:stream/promises';
import {parseStoryboard} from '@video/contract';
import {folderCache, type ClipCache} from '@video/pipeline/cache';
import {checkOutput} from '@video/pipeline/check';
import {footnote} from '@video/pipeline/footnote';
import {renderVideo} from '@video/pipeline/render';
import {narrate, writeTrack, type VoiceSource} from '@video/pipeline/voice';
import {buildTimeline, FPS} from '@video/timeline';
import {assetKey, saveAsset} from '../lib/assets';
import {collections} from '../lib/db';
import type {VideoDoc, VideoJobDoc} from '../lib/records';
import {storage} from '../lib/storage';

export class CheckError extends Error {}
export type Report = (progress: Partial<Pick<VideoJobDoc, 'stage' | 'scenesDone' | 'scenesTotal'>>) => Promise<void>;

const TYPES: Record<string, string> = {'.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.json': 'application/json', '.mp4': 'video/mp4'};

/** Keeps recordings and scene clips in the project's storage, so a retry on any machine can reuse them. */
function projectCache(job: VideoJobDoc, folder: string): ClipCache {
  const local = folderCache(folder), name = (clip: string) => `clips/${clip}`;
  return {
    async find(clip) {
      const here = await local.find(clip);
      if (here) return here;
      if (!await collections().assets.countDocuments({_id: assetKey(job, name(clip)), doomed: false})) return null;
      const file = path.join(folder, clip);
      return await storage().fetch(assetKey(job, name(clip)), file) ? file : null;
    },
    async add(clip, file) {
      const kept = await local.add(clip, file);
      await saveAsset(job, name(clip), kept, TYPES[path.extname(clip)]);
      return kept;
    },
  };
}

/** Makes one approved version into a checked video. Nothing is offered to the creator from here. */
export async function makeVideo(job: VideoJobDoc, source: VoiceSource, report: Report, signal: AbortSignal): Promise<VideoDoc> {
  const version = await collections().versions.findOne({_id: job.versionId, ownerId: job.ownerId, projectId: job.projectId});
  if (!version?.board || !version.approvedAt) throw new Error('The approved storyboard is gone');
  const board = parseStoryboard(version.board);
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'video-'));
  try {
    const cache = projectCache(job, folder);
    await report({stage: 'narration'});
    const {speech, voiceKey} = await narrate(board, source, cache, signal);
    signal.throwIfAborted();

    await report({stage: 'timing'});
    const timeline = buildTimeline(board, speech);
    const track = path.join(folder, 'narration.wav'), file = path.join(folder, 'video.mp4'), timing = path.join(folder, 'timeline.json');
    await writeTrack(board.scenes.map((s) => speech[s.id]), timeline.speechOffsets, timeline.frames / FPS, track);
    signal.throwIfAborted();

    await report({stage: 'rendering', scenesDone: 0, scenesTotal: board.scenes.length});
    await renderVideo({scenes: timeline.scenes, footnote: footnote(board, source), track, cache, output: file, signal,
      onProgress: (scenesDone, scenesTotal) => void report({scenesDone, scenesTotal}).catch(() => {})});
    signal.throwIfAborted();

    await report({stage: 'checking'});
    const check = await checkOutput(file, timeline);
    if (!check.passed) throw new CheckError(Object.entries(check.checks).filter(([, ok]) => !ok).map(([name]) => name).join(', '));
    await fs.writeFile(timing, JSON.stringify(timeline));
    const hash = createHash('sha256');
    await pipeline(createReadStream(file), hash);
    signal.throwIfAborted();

    const id = randomUUID(), names = {file: `videos/${id}/video.mp4`, timeline: `videos/${id}/timeline.json`};
    await saveAsset(job, names.file, file, 'video/mp4');
    await saveAsset(job, names.timeline, timing, 'application/json');
    let frame = 0;
    return {
      _id: id, ownerId: job.ownerId, projectId: job.projectId, versionId: job.versionId, versionNumber: job.versionNumber, jobId: job._id,
      file: assetKey(job, names.file), timeline: assetKey(job, names.timeline),
      sha256: hash.digest('hex'), bytes: (await fs.stat(file)).size, seconds: check.seconds,
      voice: board.voice, voiceSource: source, voiceKey, script: board.provenance,
      scenes: timeline.scenes.map(({scene, frames}) => { const start = frame / FPS; frame += frames; return {id: scene.id, title: scene.title, start}; }),
      checks: check.checks, missing: false, createdAt: new Date(),
    };
  } finally {
    await fs.rm(folder, {recursive: true, force: true});
  }
}
