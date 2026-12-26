import {randomUUID} from 'node:crypto';
import type {ClientSession} from 'mongodb';
import {parseStoryboard, type Storyboard} from '@video/contract';
import {collections, isDuplicate, ready, tx} from './db';
import {conflict, notFound, Problematic} from './http';
import {checkAllowance, now, ownedProject} from './projects';
import type {Problem, ProjectDoc, VersionDoc} from './records';
import {settledStage} from './stage';
import {describeChange} from './story/diff';
import {estimateTimeline, lengthVerdict, secondsOf} from './story/estimate';
import {rewriteNarration} from './story/narration';
import {queueVideo} from './videos';
import {writer} from './writer';
import {noticesFor, refuse} from './writer/checks';

const blank = (project: ProjectDoc, origin: VersionDoc['origin']): VersionDoc => ({
  _id: randomUUID(), ownerId: project.ownerId, projectId: project._id, number: null, parentId: project.activeVersionId,
  origin, state: 'planning', input: project.idea, voice: project.voice, request: null, sceneId: null, sourceRev: null,
  board: null, rev: 0, summary: '', changedScenes: [], notices: [], retimedScenes: [], problem: null, createdAt: now(), approvedAt: null,
});

/** Records the job, or finds the one already running. Returns its id only when it is new. */
async function begin(version: VersionDoc): Promise<string | null> {
  const {versions, projects} = collections();
  try {
    await tx(async (session) => {
      const {matchedCount} = await projects.updateOne({_id: version.projectId, ownerId: version.ownerId}, {$set: {stage: 'writing', updatedAt: now()}}, {session});
      if (!matchedCount) throw notFound();
      await versions.insertOne(version, {session});
    });
    return version._id;
  } catch (error) {
    if (isDuplicate(error)) return null;
    throw error;
  }
}

export async function startPlan(ownerId: string, projectId: string): Promise<string | null> {
  await ready();
  const project = await ownedProject(ownerId, projectId);
  if (!project.idea.topic.trim()) throw new Problematic(400, 'invalid', 'Enter a topic first.');
  await checkAllowance(ownerId);
  return begin(blank(project, 'plan'));
}

export async function startRevision(ownerId: string, projectId: string, ask: {versionId: string; rev: number; request: string; sceneId: string | null; fromVideo?: boolean}): Promise<string | null> {
  await ready();
  const project = await ownedProject(ownerId, projectId);
  const source = await collections().versions.findOne({_id: ask.versionId, projectId, ownerId});
  if (!source?.board || project.activeVersionId !== source._id || source.rev !== ask.rev) throw conflict('The storyboard has changed since you opened it.');
  if (ask.sceneId && !source.board.scenes.some((s) => s.id === ask.sceneId)) throw new Problematic(400, 'invalid', 'That scene is not in this storyboard.');
  await checkAllowance(ownerId);
  return begin({...blank(project, 'revision'), input: source.input, request: ask.request, sceneId: ask.sceneId, sourceRev: ask.rev, fromVideo: ask.fromVideo ?? false, notices: source.notices});
}

type Outcome = {board: Storyboard; summary: string; changedScenes: string[]; notices: string[]; story: boolean} | {problem: Problem};

async function write(version: VersionDoc): Promise<Outcome> {
  const active = writer();
  if (version.origin === 'plan') {
    const refused = refuse(version.input.topic);
    if (refused) return {problem: refused};
    const result = await active.plan({boardId: `p-${version.projectId}`, idea: version.input, voice: version.voice});
    if ('problem' in result) return result;
    return {board: result.board, summary: '', changedScenes: [], notices: noticesFor(version.input), story: true};
  }
  const refused = refuse(version.request!);
  if (refused) return {problem: refused};
  const source = (await collections().versions.findOne({_id: version.parentId!}))?.board;
  if (!source) return {problem: {code: 'stale', message: 'The storyboard this was about is gone.'}};
  const result = await active.revise({board: source, request: version.request!, sceneId: version.sceneId});
  if ('problem' in result) return result;
  const change = describeChange(source, result.board);
  if (!change.summary) return {problem: {code: 'question', message: 'That request would not change anything here. Say which scene, and what should be different.'}};
  return {board: result.board, ...change, notices: version.notices};
}

/** Runs a recorded job to its end. The browser that asked can be long gone. */
export async function runJob(versionId: string) {
  const {versions, projects} = collections();
  const version = await versions.findOne({_id: versionId, state: 'planning'});
  if (!version) return;
  let outcome: Outcome;
  try {
    outcome = await write(version);
  } catch (error) {
    // The message can hold the creator's words, so only its kind is logged.
    const status = (error as Error).message?.match(/HTTP \d+/)?.[0] ?? '';
    console.error(`[storyboard ${versionId}] ${(error as Error).name} ${status}`);
    outcome = {problem: {code: 'unavailable', message: 'The storyboard could not be written this time. Your work is safe, so try again.'}};
  }

  await tx(async (session) => {
    const project = await projects.findOne({_id: version.projectId, ownerId: version.ownerId}, {session});
    if (!project) return;
    let result = outcome;
    if ('board' in result && version.origin === 'revision') {
      // Never let an answer about older words replace newer ones.
      const unchanged = project.activeVersionId === version.parentId && await versions.countDocuments({_id: version.parentId!, rev: version.sourceRev!}, {session});
      if (!unchanged) result = {problem: {code: 'stale', message: 'The storyboard changed while this was being worked on, so the change was not applied. Ask again.'}};
    }
    if ('problem' in result) {
      const {modifiedCount} = await versions.updateOne({_id: versionId, state: 'planning'}, {$set: {state: 'failed', problem: result.problem}}, {session});
      const failed = result.problem.code === 'unavailable';
      if (modifiedCount) await projects.updateOne({_id: project._id}, {$set: {stage: failed ? 'attention' : await settledStage(project._id, session), updatedAt: now()}}, {session});
      return;
    }
    // The narrator may have been changed while this was being written.
    const {story, ...content} = result, board = {...content.board, voice: project.voice};
    const {modifiedCount} = await versions.updateOne({_id: versionId, state: 'planning'}, {$set: {
      ...content, board, voice: project.voice, state: 'review-ready', number: project.versionCount + 1, parentId: project.activeVersionId,
    }}, {session});
    if (!modifiedCount) return;
    await activate(project, versionId, board.title, session);
    // A change to pictures or caption spelling keeps the approved words, so the video can go ahead.
    const sameVoice = result.board.voice === board.voice;
    if (version.fromVideo && !story && sameVoice && !await collections().jobs.countDocuments({projectId: project._id, active: true}, {session})) {
      await approve(project, versionId, version.rev, session);
      await queueVideo(project, versionId, session);
    }
  });
}

async function activate(project: ProjectDoc, versionId: string, title: string, session: ClientSession) {
  const {versions, projects} = collections();
  await versions.updateOne({_id: project.activeVersionId ?? '', state: 'review-ready'}, {$set: {state: 'superseded'}}, {session});
  await projects.updateOne({_id: project._id}, {
    $set: {activeVersionId: versionId, updatedAt: now(), ...(!project.titleIsCustom && {title})},
    $inc: {versionCount: 1},
  }, {session});
  await projects.updateOne({_id: project._id}, {$set: {stage: await settledStage(project._id, session)}}, {session});
}

/** Starts a new draft from any earlier version. That version itself never changes. */
export async function copyVersion(ownerId: string, projectId: string, fromId: string) {
  await tx(async (session) => {
    const {versions} = collections();
    const project = await ownedProject(ownerId, projectId, session);
    const from = await versions.findOne({_id: fromId, projectId, ownerId}, {session});
    if (!from?.board) throw notFound();
    if (from._id === project.activeVersionId && from.state === 'review-ready') return;
    await refuseWhileWriting(projectId, session);
    const copy: VersionDoc = {
      ...blank(project, 'copy'), state: 'review-ready', number: project.versionCount + 1, input: from.input, notices: from.notices,
      retimedScenes: from.retimedScenes, board: {...from.board, voice: project.voice}, summary: `Copied from version ${from.number}.`,
    };
    await versions.insertOne(copy, {session});
    await activate(project, copy._id, from.board.title, session);
  });
}

async function refuseWhileWriting(projectId: string, session: ClientSession) {
  if (await collections().versions.countDocuments({projectId, state: 'planning'}, {session})) {
    throw new Problematic(409, 'busy', 'A change is still being written. Wait for it to finish first.');
  }
}

async function editable(ownerId: string, projectId: string, versionId: string, rev: number, session: ClientSession) {
  const project = await ownedProject(ownerId, projectId, session);
  const version = await collections().versions.findOne({_id: versionId, projectId, ownerId}, {session});
  if (!version?.board) throw notFound();
  if (project.activeVersionId !== versionId || version.state !== 'review-ready' || version.rev !== rev) throw conflict();
  await refuseWhileWriting(projectId, session);
  return {project, version, board: version.board};
}

export async function editNarration(ownerId: string, projectId: string, change: {versionId: string; rev: number; narration: Record<string, string>}) {
  await tx(async (session) => {
    const {versions, projects} = collections();
    const {version, board} = await editable(ownerId, projectId, change.versionId, change.rev, session);
    const known = new Set(board.scenes.map((s) => s.id));
    if (Object.keys(change.narration).some((id) => !known.has(id))) throw new Problematic(400, 'invalid', 'That scene is not in this storyboard.');
    const retimed = new Set(version.retimedScenes);
    const scenes = board.scenes.map((scene) => {
      if (!Object.hasOwn(change.narration, scene.id) || change.narration[scene.id] === scene.narration) return scene;
      const result = rewriteNarration(scene, change.narration[scene.id]);
      if (result.retimed.length) retimed.add(scene.id);
      return result.scene;
    });
    const next = parseStoryboard({...board, scenes});
    const {modifiedCount} = await versions.updateOne({_id: version._id, state: 'review-ready', rev: change.rev}, {$set: {board: next, retimedScenes: [...retimed]}, $inc: {rev: 1}}, {session});
    if (!modifiedCount) throw conflict();
    await projects.updateOne({_id: projectId, ownerId}, {$set: {stage: await settledStage(projectId, session), updatedAt: now()}}, {session});
  });
}

async function approve(project: ProjectDoc, versionId: string, rev: number, session: ClientSession) {
  const {versions, projects} = collections();
  await versions.updateMany({projectId: project._id, state: 'approved', _id: project.approvedVersionId ?? ''}, {$set: {state: 'superseded'}}, {session});
  const {modifiedCount} = await versions.updateOne({_id: versionId, state: 'review-ready', rev}, {$set: {state: 'approved', approvedAt: now()}}, {session});
  if (!modifiedCount) throw conflict();
  await projects.updateOne({_id: project._id}, {$set: {approvedVersionId: versionId, updatedAt: now()}}, {session});
}

/** Pins exactly what the creator was looking at, and starts its video. Nothing may change this version afterwards. */
export async function approveVersion(ownerId: string, projectId: string, pin: {versionId: string; rev: number}) {
  await tx(async (session) => {
    const {project, version} = await editable(ownerId, projectId, pin.versionId, pin.rev, session);
    const board = parseStoryboard(version.board);
    const verdict = lengthVerdict(secondsOf(estimateTimeline(board).frames));
    if (!verdict.ok) throw new Problematic(422, 'length', verdict.message);
    await approve(project, version._id, pin.rev, session);
    await queueVideo(project, version._id, session);
  });
}
