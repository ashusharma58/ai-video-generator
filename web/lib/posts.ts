import {randomUUID} from 'node:crypto';
import type {ClientSession} from 'mongodb';
import {captionProblem, suggestCaption} from './caption';
import {coverSeconds} from './cover';
import {collections, isDuplicate, ready, tx} from './db';
import {record} from './events';
import {conflict, notFound, Problematic} from './http';
import {blockOf, instagramView} from './instagram/connection';
import {settlePosting} from './instagram/posting';
import {instagramSetup} from './instagram/settings';
import {instantsOf, validZone} from './local-time';
import type {ConnectionDoc, PostDoc, PostView, PublishingView} from './records';

/** Long enough to change one's mind, and to upload before the time comes. */
export const LEAD_MS = 5 * 60_000;
const FURTHEST_MS = 365 * 86_400_000;
export const SENDER_LEASE_MS = 3 * 60_000;

/** Approval is for watching first, so nothing can be posted that was not approved. */
export async function approveVideo(ownerId: string, projectId: string, videoId: string) {
  await tx(async (session) => {
    const {videos, projects} = collections();
    const video = await videos.findOne({_id: videoId, projectId, ownerId}, {session});
    if (!video) throw notFound();
    if (video.missing) throw new Problematic(410, 'missing', 'The file for this video is gone. Make the video again first.');
    if (!video.approvedAt) await videos.updateOne({_id: videoId}, {$set: {approvedAt: new Date()}}, {session});
    await projects.updateOne({_id: projectId, ownerId}, {$set: {approvedVideoId: videoId}}, {session});
  });
  record('video.approved', {ownerId, projectId, videoId});
}

export type When = {local: string; timezone: string; pick: 'first' | 'second' | null} | null;
export type Payload = {
  videoId: string;
  /** The account named on screen when the person pressed the button. */
  accountId: string;
  caption: string; coverScene: string; when: When;
  /** Set once the person has agreed to post a video that is already on their account. */
  again: boolean;
};

export function dueTime(when: NonNullable<When>, now = Date.now()): {dueAt: Date; timezone: string} {
  const timezone = validZone(when.timezone);
  if (!timezone) throw new Problematic(422, 'time', 'Choose a timezone from the list.');
  const instants = instantsOf(when.local, timezone);
  if (!instants.length) throw new Problematic(422, 'time', 'Clocks skip that time on that day. Choose a different time.');
  if (instants.length > 1 && !when.pick) throw new Problematic(422, 'time', 'Clocks show that time twice on that day. Choose which one you mean.');
  const dueAt = when.pick === 'second' ? instants.at(-1)! : instants[0];
  if (dueAt.getTime() < now + LEAD_MS) throw new Problematic(422, 'time', 'Choose a time at least 5 minutes from now.');
  if (dueAt.getTime() > now + FURTHEST_MS) throw new Problematic(422, 'time', 'Choose a time within the next year.');
  return {dueAt, timezone};
}

/** Checks a decision against what is true now, and copies in everything it approves. */
async function frozen(ownerId: string, projectId: string, ask: Payload, session: ClientSession) {
  const {videos, connections, posts} = collections();
  const setup = instagramSetup();
  if (!setup.ready) throw new Problematic(503, 'instagram-setup', setup.why);
  const video = await videos.findOne({_id: ask.videoId, projectId, ownerId}, {session});
  if (!video) throw notFound();
  if (!video.approvedAt) throw new Problematic(409, 'not-approved', 'Watch and approve this video first.');
  if (video.missing) throw new Problematic(410, 'missing', 'The file for this video is gone. Make the video again first.');
  const wrong = captionProblem(ask.caption);
  if (wrong) throw new Problematic(422, 'caption', wrong);
  const connection = await connections.findOne({_id: ownerId}, {session});
  if (!connection) throw new Problematic(409, 'disconnected', 'Connect Instagram first.');
  if (connection.userId !== ask.accountId) throw new Problematic(409, 'other-account', `A different account, @${connection.username}, is connected now. Check that it is the right one, then try again.`);
  const destination = {userId: connection.userId, username: connection.username, practice: connection.practice};
  const blocked = blockOf({destination}, connection);
  if (blocked) throw new Problematic(409, blocked.code, blocked.message);
  if (!ask.again && await posts.countDocuments({projectId, videoId: video._id, state: 'published', 'destination.userId': connection.userId}, {session})) {
    throw new Problematic(409, 'already-posted', `This exact video is already on @${connection.username}.`);
  }
  const cover = coverSeconds(video, ask.coverScene);
  if (cover === null) throw new Problematic(400, 'invalid', 'That scene is not in this video.');
  const at = new Date(), time = ask.when ? dueTime(ask.when, at.getTime()) : {dueAt: at, timezone: null};
  return {
    videoId: video._id, versionNumber: video.versionNumber, file: video.file, coverScene: ask.coverScene, coverMs: Math.round(cover * 1000),
    caption: ask.caption, destination, ...time, notBefore: time.dueAt, state: ask.when ? 'scheduled' as const : 'preparing' as const,
    tries: 0, submittedAt: null, problem: null, workerId: null, leaseUntil: null,
  };
}
const rememberZone = (ownerId: string, timezone: string | null, session: ClientSession) => (timezone
  ? collections().preferences.updateOne({_id: ownerId}, {$set: {timezone}}, {upsert: true, session}) : undefined);

/** Records one decision to post, now or later. Repeating the same request changes nothing. */
export async function createPost(ownerId: string, projectId: string, requestId: string, ask: Payload) {
  await ready();
  const {posts, projects} = collections();
  try {
    const made = await tx(async (session) => {
      if (!await projects.countDocuments({_id: projectId, ownerId}, {session})) throw notFound();
      if (await posts.countDocuments({ownerId, requestId}, {session})) return null;
      if (await posts.countDocuments({projectId, live: true}, {session})) throw new Problematic(409, 'busy', 'This project already has a post waiting. Change that one, or cancel it first.');
      const content = await frozen(ownerId, projectId, ask, session);
      const _id = randomUUID();
      await posts.insertOne({
        _id, ownerId, projectId, requestId, live: true, rev: 0, ...content,
        uploadId: null, uploadedAt: null, mediaId: null, permalink: null, captionMissing: false, createdAt: new Date(), publishedAt: null,
      }, {session});
      await rememberZone(ownerId, content.timezone, session);
      await settlePosting(projectId, session);
      return _id;
    });
    if (made) record(ask.when ? 'post.scheduled' : 'post.requested', {ownerId, projectId, videoId: ask.videoId, postId: made});
  } catch (error) {
    // Two requests at the same moment: the other one won, and it is either this same click or shown on the page.
    if (!isDuplicate(error)) throw error;
  }
}

async function ownedPost(ownerId: string, projectId: string, postId: string, session?: ClientSession): Promise<PostDoc> {
  const post = await collections().posts.findOne({_id: postId, projectId, ownerId}, {session});
  if (!post) throw notFound();
  return post;
}
const started = () => new Problematic(409, 'started', 'It is too late to change this post, because it is already on its way to Instagram.');

/** New time, caption, cover, video or account for a post that is still waiting. Each needs the person's say. */
export async function changePost(ownerId: string, projectId: string, postId: string, rev: number, ask: Payload) {
  await tx(async (session) => {
    const post = await ownedPost(ownerId, projectId, postId, session);
    if (post.state !== 'scheduled' && post.state !== 'attention') throw started();
    if (post.rev !== rev) throw conflict('This post was changed in another tab. Check it, then try again.');
    // Agreeing to post a video a second time holds for this post, whatever else about it changes.
    const again = ask.again || (post.videoId === ask.videoId && post.destination.userId === ask.accountId);
    const content = await frozen(ownerId, projectId, {...ask, again}, session);
    // An upload can be published once at most. Keeping it for an unchanged post means that a second try can never make a second post.
    const same = post.videoId === content.videoId && post.caption === content.caption && post.coverMs === content.coverMs && post.destination.userId === content.destination.userId;
    const {modifiedCount} = await collections().posts.updateOne({_id: postId, rev, state: post.state},
      {$set: {...content, ...(!same && {uploadId: null, uploadedAt: null})}, $inc: {rev: 1}}, {session});
    if (!modifiedCount) throw started();
    await rememberZone(ownerId, content.timezone, session);
    await settlePosting(projectId, session);
  });
  record('post.changed', {ownerId, projectId, videoId: ask.videoId, postId, code: ask.when ? 'scheduled' : 'now'});
}

/** Works until the moment the video is made public. */
export async function cancelPost(ownerId: string, projectId: string, postId: string) {
  const ended = await tx(async (session) => {
    const post = await ownedPost(ownerId, projectId, postId, session);
    if (post.state === 'cancelled') return false;
    const {modifiedCount} = await collections().posts.updateOne({_id: postId, state: {$in: ['scheduled', 'preparing', 'attention']}},
      {$set: {state: 'cancelled', live: false, workerId: null, leaseUntil: null}, $inc: {rev: 1}}, {session});
    if (!modifiedCount) throw new Problematic(409, 'started', post.state === 'published' ? 'This is already on Instagram. Delete it there if you do not want it.' : 'It is too late to cancel. The video has already been handed to Instagram.');
    await settlePosting(projectId, session);
    return true;
  });
  if (ended) record('post.cancelled', {ownerId, projectId, postId});
}

/** For a post whose outcome is unknown: ask Instagram again now. */
export async function recheckPost(ownerId: string, projectId: string, postId: string) {
  await ownedPost(ownerId, projectId, postId);
  await collections().posts.updateOne({_id: postId, state: 'unknown'}, {$set: {notBefore: new Date()}});
}
/** For a post whose outcome is unknown: the person has looked on Instagram and says what they saw. */
export async function settleByHand(ownerId: string, projectId: string, postId: string, posted: boolean) {
  await tx(async (session) => {
    await ownedPost(ownerId, projectId, postId, session);
    const at = new Date();
    const {modifiedCount} = await collections().posts.updateOne({_id: postId, state: 'unknown'}, {$set: posted
      ? {state: 'published', live: false, publishedAt: at, problem: null, workerId: null, leaseUntil: null}
      : {state: 'attention', problem: {code: 'not-posted', message: 'You checked, and it is not on Instagram. You can post it again.'}, workerId: null, leaseUntil: null}, $inc: {rev: 1}}, {session});
    if (!modifiedCount) throw conflict('Instagram has answered meanwhile.');
    await settlePosting(projectId, session);
  });
  record(posted ? 'post.published' : 'post.failed', {ownerId, projectId, postId, code: 'by-hand'});
}

/** Part of deleting a project. Refuses while nobody knows whether a post went out. */
export async function endPostsOf(projectId: string, session: ClientSession) {
  const {posts} = collections();
  if (await posts.countDocuments({projectId, state: {$in: ['publishing', 'unknown']}}, {session})) {
    throw new Problematic(409, 'busy', 'A post from this video is on its way to Instagram. Wait until its result is known, then delete.');
  }
  await posts.deleteMany({projectId}, {session});
}
/** When someone loses access to the app, nothing more goes out in their name. */
export async function stopPostsOf(ownerId: string): Promise<number> {
  const {posts} = collections(), waiting = await posts.find({ownerId, state: {$in: ['scheduled', 'preparing']}}).toArray();
  for (const post of waiting) {
    await posts.updateOne({_id: post._id, state: {$in: ['scheduled', 'preparing']}}, {
      $set: {state: 'attention', workerId: null, leaseUntil: null, problem: {code: 'access', message: 'Your access was removed, so this was not posted. Choose a new time if you still want it to go out.'}}, $inc: {rev: 1},
    });
    await settlePosting(post.projectId);
  }
  return waiting.length;
}

const view = (p: PostDoc, connection: ConnectionDoc | null, lost: Set<string>): PostView => {
  const waiting = p.state === 'scheduled' || p.state === 'unknown';
  const missing = p.state === 'scheduled' && lost.has(p.videoId) ? {code: 'missing' as const, message: MISSING} : null;
  return {
    id: p._id, state: p.state, live: p.live, rev: p.rev, videoId: p.videoId, versionNumber: p.versionNumber, coverScene: p.coverScene, caption: p.caption,
    timezone: p.timezone, permalink: p.permalink, captionMissing: p.captionMissing, problem: (waiting ? blockOf(p, connection) ?? missing : null) ?? p.problem,
    username: p.destination.username, accountId: p.destination.userId, practice: p.destination.practice,
    dueAt: p.dueAt.toISOString(), publishedAt: p.publishedAt?.toISOString() ?? null,
  };
};
export const MISSING = 'The video file is gone, so it cannot be posted. Make the video again, watch it, then choose it here.';

export async function publishingView(ownerId: string, projectId: string): Promise<PublishingView> {
  const {posts, connections, publishers, preferences, projects, videos, versions} = collections();
  const [project, found, connection, instagram, alive, preference, lost] = await Promise.all([
    projects.findOne({_id: projectId, ownerId}, {projection: {approvedVideoId: 1}}),
    posts.find({ownerId, projectId}).sort({createdAt: -1}).limit(20).toArray(),
    connections.findOne({_id: ownerId}), instagramView(ownerId),
    publishers.countDocuments({seenAt: {$gt: new Date(Date.now() - 60_000)}}),
    preferences.findOne({_id: ownerId}),
    videos.find({ownerId, projectId, missing: true}).project<{_id: string}>({_id: 1}).toArray(),
  ]);
  const approved = project?.approvedVideoId ? await videos.findOne({_id: project.approvedVideoId, ownerId}) : null;
  const version = approved && await versions.findOne({_id: approved.versionId, ownerId}, {projection: {board: 1}});
  const missing = new Set(lost.map((v) => v._id));
  return {
    approvedVideoId: approved?._id ?? null, suggestedCaption: version?.board ? suggestCaption(version.board) : '',
    posts: found.map((p) => view(p, connection, missing)), instagram, timezone: preference?.timezone ?? null, senderRunning: alive > 0,
  };
}
