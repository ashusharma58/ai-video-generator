import {collections, tx} from './db';
import {record} from './events';
import {breakConnection, openFor} from './instagram/connection';
import {InstagramError, type Fault} from './instagram/graph';
import {settlePosting} from './instagram/posting';
import {mediaPass} from './instagram/secrets';
import {appAddress} from './instagram/settings';
import {MISSING, SENDER_LEASE_MS} from './posts';
import type {PostDoc, PostProblem} from './records';
import {storage} from './storage';
import {markMissing} from './videos';

// The sender's side of a post. Each turn does one small step and lets go again, so nothing is
// lost when it stops, and several can run at once. The rule that matters most: `publish` is
// called only after `publishing` has been recorded, and a post found in that state is never
// sent again. It is looked up instead.

/** After an outage longer than this, a post waits for its owner instead of appearing unexpectedly late. */
export const WINDOW_MS = 15 * 60_000;
/** Instagram forgets an upload after 24 hours. */
const UPLOAD_LIFE_MS = 23 * 3_600_000;
/** How long Instagram may keep saying "not published" before that is believed. */
const DOUBT_MS = 5 * 60_000;
const GIVE_UP_ASKING_MS = 26 * 3_600_000;
const LINK_SECONDS = 2 * 3_600;
const SECOND = 1000, MINUTE = 60_000;
const after = (waits: number[], tries: number) => waits[Math.min(tries, waits.length - 1)];
const PROCESSING = [15, 30, 60].map((s) => s * SECOND), RETRY = [15, 60, 120, 180].map((s) => s * SECOND);
const ASKING = [15 * SECOND, 30 * SECOND, MINUTE, 2 * MINUTE, 2 * MINUTE, 5 * MINUTE, 15 * MINUTE, 30 * MINUTE, 60 * MINUTE];

const PROBLEMS: Record<Exclude<PostProblem['code'], 'disconnected' | 'reconnect' | 'other-account' | 'access'>, string> = {
  late: 'This could not go out at its time, and more than 15 minutes have passed, so it was not posted. Post it now, or choose a new time.',
  missing: MISSING,
  'daily-limit': 'This account has reached Instagram’s limit for posts in 24 hours. Choose a later time.',
  restricted: 'Instagram has limited what this account can do. Open Instagram, deal with any notice there, then try again.',
  rejected: 'Instagram would not accept this video or caption. Change the caption and try again. If that does not help, download the video and post it yourself.',
  fetch: 'Instagram could not download the video from this app. Try again in a few minutes.',
  busy: 'Instagram was not able to take the post. Nothing was posted. Try again in a while.',
  processing: 'Instagram took too long to prepare the video. Nothing was posted. Try again.',
  setup: 'Instagram is not set up in this copy of the app any more. Nothing was posted.',
  'not-posted': 'Instagram confirms that this was not posted. You can try again.',
};
type Known = keyof typeof PROBLEMS;
const say = (code: Known): PostProblem => ({code, message: PROBLEMS[code]});
const FINAL: Partial<Record<Fault, Known>> = {'daily-limit': 'daily-limit', restricted: 'restricted', rejected: 'rejected'};
const ids = (post: PostDoc) => ({ownerId: post.ownerId, projectId: post.projectId, videoId: post.videoId, postId: post._id});
const log = (post: PostDoc, text: string) => console.log(`[post ${post._id.slice(0, 8)}] ${text}`);

export async function claimPost(workerId: string): Promise<PostDoc | null> {
  const at = new Date();
  const post = await collections().posts.findOneAndUpdate(
    {live: true, state: {$in: ['scheduled', 'preparing', 'publishing', 'unknown']}, notBefore: {$lte: at}, $or: [{leaseUntil: null}, {leaseUntil: {$lt: at}}]},
    [{$set: {
      workerId, leaseUntil: new Date(at.getTime() + SENDER_LEASE_MS),
      // Whoever was publishing has died. It may or may not have gone out.
      state: {$switch: {branches: [{case: {$eq: ['$state', 'scheduled']}, then: 'preparing'}, {case: {$eq: ['$state', 'publishing']}, then: 'unknown'}], default: '$state'}},
    }}],
    {sort: {notBefore: 1}, returnDocument: 'after'},
  );
  if (post) await settlePosting(post.projectId);
  return post;
}

type Change = Partial<Omit<PostDoc, '_id'>>;
/** Every change names the worker that holds the post, so one that lost its claim changes nothing. */
async function change(post: PostDoc, set: Change): Promise<boolean> {
  return tx(async (session) => {
    const {modifiedCount} = await collections().posts.updateOne({_id: post._id, workerId: post.workerId, state: post.state}, {$set: set}, {session});
    if (modifiedCount) await settlePosting(post.projectId, session);
    return modifiedCount > 0;
  });
}
const FREE = {workerId: null, leaseUntil: null};
const wait = (post: PostDoc, ms: number, set: Change = {}) => change(post, {...FREE, tries: post.tries + 1, ...set, notBefore: new Date(Date.now() + ms)});
async function stop(post: PostDoc, problem: PostProblem, set: Change = {}) {
  log(post, `needs attention: ${problem.code}`);
  if (await change(post, {...FREE, ...set, state: 'attention', problem, rev: post.rev + 1})) record('post.failed', {...ids(post), code: problem.code});
}
const anew: Change = {uploadId: null, uploadedAt: null};

/** Does the next step for a claimed post. */
export async function advance(post: PostDoc) {
  try {
    await (post.state === 'unknown' ? ask(post) : prepare(post));
  } catch (error) {
    // A fault of ours. Nothing has been published in this turn, because that step handles its own faults.
    console.error(`[post ${post._id.slice(0, 8)}] ${(error as Error).name}: ${(error as Error).message.split('\n')[0].slice(0, 200)}`);
    await wait(post, after(post.state === 'unknown' ? ASKING : RETRY, post.tries));
  }
}

async function prepare(post: PostDoc) {
  if (Date.now() > post.dueAt.getTime() + WINDOW_MS) return stop(post, post.problem ?? say('late'));
  const open = await openFor(post);
  if ('problem' in open) return stop(post, open.problem);
  const {api, connection} = open, {userId} = post.destination;
  try {
    if (!post.uploadId || post.uploadedAt!.getTime() < Date.now() - UPLOAD_LIFE_MS) {
      const link = await linkFor(post);
      if (!link) return stop(post, say('missing'));
      const full = await api.atDailyLimit(userId).catch((error) => {
        // Only a check ahead of time. Publishing has the last word.
        if (error instanceof InstagramError && error.fault === 'login') throw error;
        return false;
      });
      if (full) return stop(post, say('daily-limit'));
      const uploadId = await api.upload(userId, {url: link, caption: post.caption, coverMs: post.coverMs});
      log(post, 'uploading');
      await wait(post, PROCESSING[0], {uploadId, uploadedAt: new Date(), tries: 0, problem: null});
      return;
    }
    const {state, subcode} = await api.uploadStatus(post.uploadId);
    if (state === 'IN_PROGRESS') return void await wait(post, after(PROCESSING, post.tries), {problem: say('processing')});
    if (state === 'PUBLISHED') return confirm(post, api, null, false);
    if (state === 'EXPIRED') return void await wait(post, 0, anew);
    if (state !== 'FINISHED') {
      // Its own trouble or a failed download may pass. Anything else will fail the same way again.
      const code = subcode === 2207003 || subcode === 2207052 ? 'fetch' : subcode === 2207001 || subcode === 2207032 || subcode === 2207053 ? 'busy' : 'rejected';
      log(post, `upload failed: ${subcode ?? 'no reason given'}`);
      return code === 'rejected' ? stop(post, say(code), anew) : void await wait(post, after(RETRY, post.tries), {...anew, problem: say(code)});
    }
  } catch (error) {
    if (!(error instanceof InstagramError)) throw error;
    log(post, error.message);
    if (error.fault === 'login') return lostLogin(post, connection);
    const final = FINAL[error.fault];
    if (final) return stop(post, say(final), final === 'rejected' ? anew : {});
    const lost = error.fault === 'expired' || error.fault === 'fetch';
    await wait(post, after(RETRY, post.tries), {...(lost && anew), problem: say(error.fault === 'fetch' ? 'fetch' : 'busy')});
    return;
  }
  await publish(post, open);
}

async function lostLogin(post: PostDoc, connection: Parameters<typeof breakConnection>[0], set: Change = {}) {
  await breakConnection(connection);
  const now = await openFor(post);
  return 'problem' in now ? stop(post, now.problem, set) : void await wait(post, RETRY[0], set);
}

/** Clear refusals, after which nothing can have gone out. Any other fault leaves doubt. */
const REFUSED: Fault[] = ['login', 'busy', 'daily-limit', 'restricted', 'not-ready'];

async function publish(post: PostDoc, {api, connection}: Extract<Awaited<ReturnType<typeof openFor>>, {api: unknown}>) {
  // From here it cannot be cancelled. If someone just did, this finds nothing to change and stops.
  if (!await change(post, {state: 'publishing', submittedAt: new Date(), problem: null})) return;
  const sent: PostDoc = {...post, state: 'publishing'};
  let result;
  try {
    result = await api.publish(post.destination.userId, post.uploadId!);
  } catch (error) {
    const fault = error instanceof InstagramError ? error : null;
    log(post, `publishing: ${fault?.message ?? (error as Error).name}`);
    if (fault && REFUSED.includes(fault.fault) && fault.status >= 400 && fault.status < 500) {
      const back: Change = {state: 'preparing', submittedAt: null};
      if (fault.fault === 'login') return lostLogin(sent, connection, back);
      const final = FINAL[fault.fault];
      return final ? stop(sent, say(final), {submittedAt: null}) : void await wait(sent, after(RETRY, post.tries), {...back, problem: say('busy')});
    }
    log(post, 'outcome unknown, asking Instagram');
    if (await wait(sent, ASKING[0], {state: 'unknown', tries: 0})) record('post.unknown', ids(post));
    return;
  }
  await confirm(sent, api, result.mediaId, result.captionMissing);
}

type Api = Extract<Awaited<ReturnType<typeof openFor>>, {api: unknown}>['api'];
/** Records that Instagram has it. True whoever holds the post by now, so this does not depend on the claim. */
async function confirm(post: PostDoc, api: Api, mediaId: string | null, captionMissing: boolean) {
  const {posts} = collections(), at = new Date();
  const first = await tx(async (session) => {
    const {modifiedCount} = await posts.updateOne({_id: post._id, live: true}, {$set: {...FREE, state: 'published', live: false, mediaId, captionMissing, problem: null, publishedAt: at}, $inc: {rev: 1}}, {session});
    if (modifiedCount) await settlePosting(post.projectId, session);
    return modifiedCount > 0;
  });
  if (first) record('post.published', {...ids(post), ...(captionMissing && {code: 'caption-missing'})});
  log(post, 'published');
  // The address is a convenience. Not finding it changes nothing about the post.
  try {
    if (mediaId) return void await posts.updateOne({_id: post._id}, {$set: {permalink: await api.permalink(mediaId)}});
    const since = (post.submittedAt ?? post.uploadedAt ?? at).getTime() - MINUTE;
    const matches = (await api.recent(post.destination.userId)).filter((m) => m.at.getTime() >= since && m.caption.trim() === post.caption.trim());
    if (matches.length === 1) await posts.updateOne({_id: post._id}, {$set: {mediaId: matches[0].id, permalink: matches[0].permalink}});
  } catch (error) { log(post, `no address: ${(error as Error).message}`); }
}

/** Finds out what happened to a post that may have gone out. This never publishes. */
async function ask(post: PostDoc) {
  const age = Date.now() - (post.submittedAt ?? post.createdAt).getTime();
  if (age > GIVE_UP_ASKING_MS) return void await wait(post, 365 * 86_400_000);
  const later = after(ASKING, post.tries), open = await openFor(post);
  // Without the account there is no way to ask. The person can reconnect, or look for themselves.
  if ('problem' in open) return void await wait(post, 5 * MINUTE);
  let state;
  try {
    ({state} = await open.api.uploadStatus(post.uploadId!));
  } catch (error) {
    if (!(error instanceof InstagramError)) throw error;
    log(post, `asking: ${error.message}`);
    if (error.fault === 'login') await breakConnection(open.connection);
    return void await wait(post, later);
  }
  if (state === 'PUBLISHED') return confirm(post, open.api, null, false);
  if (state === 'EXPIRED' || state === 'ERROR') return stop(post, say('not-posted'), anew);
  // The upload is kept, so trying again publishes the same one, which Instagram allows only once.
  if (state === 'FINISHED' && age > DOUBT_MS) return stop(post, say('not-posted'));
  await wait(post, later);
}

/** Where Instagram can download the video for the next two hours, without an account here. Null when the file is gone. */
async function linkFor(post: PostDoc): Promise<string | null> {
  const files = storage(), video = await collections().videos.findOne({_id: post.videoId, ownerId: post.ownerId, missing: false});
  if (!video) return null;
  if (!await files.has(post.file)) { await markMissing(video); return null; }
  return await files.link?.(post.file, 'video/mp4', LINK_SECONDS) ?? `${appAddress()}/api/instagram/media/${mediaPass(post._id, LINK_SECONDS)}`;
}
