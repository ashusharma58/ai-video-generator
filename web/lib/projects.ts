import {randomUUID} from 'node:crypto';
import type {ClientSession, Filter} from 'mongodb';
import {collections, ready, tx} from './db';
import {conflict, notFound, Problematic} from './http';
import {record} from './events';
import type {CardPost, Idea, MessageView, PostDoc, ProjectCard, ProjectDoc, ProjectView, Stage, VersionDoc, VersionView, Voice} from './records';
import {sweepAssets} from './assets';
import {conversation} from './story/talk';
import {endPostsOf, publishingView} from './posts';
import {jobAndVideos, reapJobs} from './videos';
import {hasGemini, writer} from './writer';

/** Longer than any writing job is allowed to run, so whatever is older has died. */
const STALE_AFTER_MS = 6 * 60_000;
const PAGE = 24;
const AI_REQUESTS_PER_HOUR = 40;

export const now = () => new Date();

export async function preferredVoice(ownerId: string): Promise<Voice> {
  return (await collections().preferences.findOne({_id: ownerId}))?.voice ?? 'indian-english-female';
}
export async function savePreferredVoice(ownerId: string, voice: Voice, session?: ClientSession): Promise<{voice: Voice}> {
  await collections().preferences.updateOne({_id: ownerId}, {$set: {voice}}, {upsert: true, session});
  return {voice};
}

export async function createProject(ownerId: string): Promise<{id: string}> {
  await ready();
  const at = now();
  const project: ProjectDoc = {
    _id: randomUUID(), ownerId, title: 'Untitled video', titleIsCustom: false, voice: await preferredVoice(ownerId),
    idea: {topic: '', audience: '', notes: ''}, rev: 0, stage: 'idea', activeVersionId: null, approvedVersionId: null,
    versionCount: 0, createdAt: at, updatedAt: at,
  };
  await collections().projects.insertOne(project);
  record('project.created', {ownerId, projectId: project._id});
  return {id: project._id};
}

/** Marks writing that died with its server as interrupted, so nobody waits for ever. */
export async function recoverStale(scope: {ownerId: string; projectId?: string}) {
  const {versions, projects} = collections();
  const stale = await versions.find({...scope, state: 'planning', createdAt: {$lt: new Date(Date.now() - STALE_AFTER_MS)}}).toArray();
  for (const version of stale) {
    const {modifiedCount} = await versions.updateOne({_id: version._id, state: 'planning'}, {$set: {
      state: 'failed', problem: {code: 'interrupted', message: 'Writing stopped before it finished. Your work is safe, so try again.'},
    }});
    if (modifiedCount) await projects.updateOne({_id: version.projectId, stage: 'writing'}, {$set: {stage: 'attention'}});
  }
}

export const FILTERS = {
  all: undefined, drafts: ['idea', 'writing', 'review'], making: ['making'], ready: 'video', scheduled: 'scheduled', published: 'published', attention: 'attention',
} satisfies Record<string, Stage[] | 'video' | 'scheduled' | 'published' | 'attention' | undefined>;
export type FilterName = keyof typeof FILTERS;

export async function listProjects(ownerId: string, filter: FilterName, cursor?: string): Promise<{cards: ProjectCard[]; next: string | null}> {
  await ready();
  await Promise.all([recoverStale({ownerId}), reapJobs({ownerId})]);
  const query: Filter<ProjectDoc> = {ownerId};
  const wanted = FILTERS[filter], and: Filter<ProjectDoc>[] = [];
  if (wanted === 'video') query.latestVideoId = {$type: 'string'};
  else if (wanted === 'scheduled') query.posting = {$in: ['scheduled', 'posting']};
  else if (wanted === 'published') query.publishedAt = {$type: 'date'};
  else if (wanted === 'attention') and.push({$or: [{stage: 'attention'}, {posting: 'attention'}]});
  else if (wanted) query.stage = {$in: wanted};
  if (cursor) {
    const [at, id] = cursor.split('_'), date = new Date(Number(at));
    if (!id || Number.isNaN(date.getTime())) throw new Problematic(400, 'invalid', 'That page does not exist.');
    and.push({$or: [{updatedAt: {$lt: date}}, {updatedAt: date, _id: {$lt: id}}]});
  }
  if (and.length) query.$and = and;
  const found = await collections().projects.find(query).sort({updatedAt: -1, _id: -1}).limit(PAGE + 1).toArray();
  const page = found.slice(0, PAGE), last = page.at(-1);
  const covers = await collections().versions
    .find({ownerId, _id: {$in: page.flatMap((p) => p.activeVersionId ?? [])}}).project<Pick<VersionDoc, '_id' | 'board'>>({board: 1}).toArray();
  const boards = new Map(covers.map((v) => [v._id, v.board]));
  const posts = await collections().posts.find({ownerId, projectId: {$in: page.flatMap((p) => (p.posting ? p._id : []))}, $or: [{live: true}, {state: 'published'}]})
    .project<Pick<PostDoc, 'projectId' | 'live' | 'dueAt' | 'timezone' | 'destination' | 'publishedAt'>>({projectId: 1, live: 1, dueAt: 1, timezone: 1, destination: 1, publishedAt: 1}).sort({live: 1, publishedAt: 1}).toArray();
  // The live one, or else the last to go out, comes last and wins.
  const latest = new Map(posts.map((p) => [p.projectId, p]));
  const cardPost = (p: ProjectDoc): CardPost | null => {
    const post = p.posting && latest.get(p._id);
    return post ? {posting: p.posting!, dueAt: post.live ? post.dueAt.toISOString() : null, timezone: post.timezone, username: post.destination.username, practice: post.destination.practice} : null;
  };
  return {
    cards: page.map((p) => {
      const board = p.activeVersionId ? boards.get(p.activeVersionId) : null;
      return {id: p._id, title: p.title, topic: p.idea.topic.slice(0, 160), stage: p.stage, updatedAt: p.updatedAt.toISOString(),
        cover: board ? {...board, scenes: board.scenes.slice(0, 1)} : null, videoId: p.latestVideoId ?? null, post: cardPost(p)};
    }),
    next: found.length > PAGE && last ? `${last.updatedAt.getTime()}_${last._id}` : null,
  };
}

export async function ownedProject(ownerId: string, id: string, session?: ClientSession): Promise<ProjectDoc> {
  const project = await collections().projects.findOne({_id: id, ownerId}, {session});
  if (!project) throw notFound();
  return project;
}

const versionView = (v: VersionDoc): VersionView => ({
  id: v._id, number: v.number!, origin: v.origin, state: v.state, request: v.request, summary: v.summary,
  changedScenes: v.changedScenes, notices: v.notices, retimedScenes: v.retimedScenes, input: v.input, board: v.board!, rev: v.rev,
  createdAt: v.createdAt.toISOString(), approvedAt: v.approvedAt?.toISOString() ?? null,
});

export async function projectView(ownerId: string, id: string): Promise<ProjectView> {
  await ready();
  await ownedProject(ownerId, id);
  await Promise.all([recoverStale({ownerId, projectId: id}), reapJobs({ownerId, projectId: id})]);
  const {versions} = collections();
  // One read of the versions, newest first. Boards other than the active one are left behind.
  const [project, log, made, publishing] = await Promise.all([
    ownedProject(ownerId, id),
    versions.find({ownerId, projectId: id}).project<Omit<VersionDoc, 'board'>>({board: 0}).sort({createdAt: -1}).limit(100).toArray(),
    jobAndVideos(ownerId, id),
    publishingView(ownerId, id),
  ]);
  const active = project.activeVersionId ? await versions.findOne({_id: project.activeVersionId, ownerId}) : null;
  const pending = log.find((v) => v.state === 'planning');
  const latest = log[0];
  return {
    id, title: project.title, voice: project.voice, idea: project.idea, rev: project.rev, stage: project.stage, updatedAt: project.updatedAt.toISOString(),
    active: active && versionView(active), approvedVersionId: project.approvedVersionId,
    pending: pending ? {id: pending._id, origin: pending.origin, request: pending.request, startedAt: pending.createdAt.toISOString()} : null,
    problem: latest?.state === 'failed' && latest.problem ? {...latest.problem, origin: latest.origin, request: latest.request} : null,
    history: log.filter((v) => v.number !== null).map((v) => ({
      id: v._id, number: v.number!, origin: v.origin, state: v.state, request: v.request, summary: v.summary,
      createdAt: v.createdAt.toISOString(), approvedAt: v.approvedAt?.toISOString() ?? null,
    })),
    talk: conversation(log),
    ...made,
    publishing,
    standInWriter: !hasGemini(),
  };
}

export async function updateProject(ownerId: string, id: string, change: {rev: number; title?: string; voice?: Voice; idea?: Partial<Idea>}) {
  await tx(async (session) => {
    const {projects, versions} = collections();
    const project = await ownedProject(ownerId, id, session);
    if (project.rev !== change.rev) throw conflict();
    await projects.updateOne({_id: id, ownerId}, {
      $set: {
        updatedAt: now(), idea: {...project.idea, ...change.idea},
        ...(change.title !== undefined && {title: change.title, titleIsCustom: true}),
        ...(change.voice && {voice: change.voice}),
      },
      $inc: {rev: 1},
    }, {session});
    if (change.voice && change.voice !== project.voice) {
      await savePreferredVoice(ownerId, change.voice, session);
      // An approved version keeps the narrator it was approved with.
      if (project.activeVersionId) {
        await versions.updateOne({_id: project.activeVersionId, ownerId, state: 'review-ready'},
          {$set: {voice: change.voice, 'board.voice': change.voice}, $inc: {rev: 1}}, {session});
      }
    }
  });
}

export async function deleteProject(ownerId: string, id: string) {
  await tx(async (session) => {
    const {projects, versions, messages, jobs, videos, assets} = collections();
    const {deletedCount} = await projects.deleteOne({_id: id, ownerId}, {session});
    if (!deletedCount) throw notFound();
    await endPostsOf(id, session);
    // Writing that is still running finds nothing to save its result to, and stops.
    await versions.deleteMany({projectId: id, ownerId}, {session});
    await messages.deleteMany({projectId: id, ownerId}, {session});
    // A video still being made finds its job gone at its next sign of life, and stops.
    await jobs.deleteMany({projectId: id, ownerId}, {session});
    await videos.deleteMany({projectId: id, ownerId}, {session});
    await assets.updateMany({projectId: id, ownerId}, {$set: {doomed: true}}, {session});
  });
  // Access has already gone. If this is interrupted, a video worker finishes it.
  await sweepAssets().catch((error) => console.error(`[files] ${(error as Error).name}`));
}

/** A simple ceiling so that a bug or a stuck key cannot run up provider use. */
export async function checkAllowance(ownerId: string) {
  const since = new Date(Date.now() - 3_600_000);
  const {versions, messages} = collections();
  const [written, asked] = await Promise.all([
    versions.countDocuments({ownerId, origin: {$ne: 'copy'}, createdAt: {$gt: since}}),
    messages.countDocuments({ownerId, role: 'user', createdAt: {$gt: since}}),
  ]);
  if (written + asked >= AI_REQUESTS_PER_HOUR) throw new Problematic(429, 'limit', 'You have reached this hour’s limit for writing requests. Your work is saved, so try again in a while.');
}

export async function ideaMessages(ownerId: string, projectId: string): Promise<MessageView[]> {
  await ownedProject(ownerId, projectId);
  const found = await collections().messages.find({ownerId, projectId}).sort({createdAt: -1}).limit(60).toArray();
  return found.reverse().map((m) => ({id: m._id, role: m.role, text: m.text, ideas: m.ideas, standIn: m.standIn}));
}

export async function brainstorm(ownerId: string, projectId: string, text: string): Promise<MessageView[]> {
  await ready();
  const project = await ownedProject(ownerId, projectId);
  await checkAllowance(ownerId);
  const {messages, projects} = collections();
  const message = (role: 'user' | 'assistant', content: Pick<MessageView, 'text' | 'ideas'>, standIn: boolean) =>
    messages.insertOne({_id: randomUUID(), ownerId, projectId, role, ...content, standIn, createdAt: now()});
  await message('user', {text, ideas: []}, false);
  record('ideas.asked', {ownerId, projectId});
  const history = await ideaMessages(ownerId, projectId);
  const active = writer();
  let answer;
  try {
    answer = await active.suggest(history.slice(-12).map(({role, text: t, ideas}) => ({role, text: t, ideas})), project.idea);
  } catch (error) {
    console.error(`[ideas ${projectId}] ${(error as Error).name}`);
    throw new Problematic(502, 'unavailable', 'The writer did not answer. Your message is saved, so try again in a minute.');
  }
  // The project may have been deleted while the writer was thinking.
  if (await projects.countDocuments({_id: projectId, ownerId})) await message('assistant', answer, active.standIn);
  return ideaMessages(ownerId, projectId);
}
