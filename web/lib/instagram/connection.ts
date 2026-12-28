import {createHash, randomBytes, randomUUID} from 'node:crypto';
import type {ClientSession} from 'mongodb';
import {collections, isDuplicate, ready, tx} from '../db';
import {record} from '../events';
import {Problematic} from '../http';
import type {ConnectionDoc, InstagramView, PostDoc, PostProblem} from '../records';
import {refreshPosting} from './posting';
import {account, InstagramError, loginAddress, redeem, renew, SCOPES} from './graph';
import {seal, unseal} from './secrets';
import {instagramSetup, type InstagramSettings} from './settings';

const STATE_MINUTES = 15, DAY = 86_400_000;
/** Connections last 60 days and can be renewed once a day old, so weekly leaves many chances. */
const RENEW_EVERY = 7 * DAY;
const hashed = (state: string) => createHash('sha256').update(state).digest('hex');

export async function instagramView(ownerId: string): Promise<InstagramView> {
  const setup = instagramSetup(), found = await collections().connections.findOne({_id: ownerId});
  return {
    unavailable: setup.ready ? null : setup.why, practice: setup.ready && setup.settings.practice,
    account: found && {id: found.userId, username: found.username, type: found.type, needsReconnect: !usable(found)},
  };
}
/** Whether posts can go out through it. A practice account never counts once the real Instagram is set up, or the other way round. */
export function usable(connection: ConnectionDoc): boolean {
  const setup = instagramSetup();
  return connection.state === 'connected' && connection.token !== null && connection.expiresAt > new Date() && setup.ready && setup.settings.practice === connection.practice;
}

export async function beginConnect(ownerId: string, returnTo: string): Promise<{url: string}> {
  await ready();
  const setup = instagramSetup();
  if (!setup.ready) throw new Problematic(503, 'instagram-setup', setup.why);
  const state = randomBytes(32).toString('base64url');
  await collections().connectStates.insertOne({_id: hashed(state), ownerId, returnTo, expiresAt: new Date(Date.now() + STATE_MINUTES * 60_000)});
  record('instagram.started', {ownerId});
  return {url: loginAddress(setup.settings, state)};
}

/** What the person reads after coming back from Instagram. The words are in components/Instagram.tsx. */
export type ConnectResult = 'connected' | 'cancelled' | 'expired' | 'permission' | 'personal' | 'taken' | 'failed';

export async function finishConnect(ownerId: string | null, query: URLSearchParams): Promise<{result: ConnectResult; returnTo: string}> {
  await ready();
  const state = query.get('state') ?? '';
  // Used up at the first attempt, whoever makes it, so an address that leaks is worth nothing.
  const pending = await collections().connectStates.findOneAndDelete({_id: hashed(state)});
  if (!pending || !ownerId || pending.ownerId !== ownerId || pending.expiresAt < new Date()) return {result: 'expired', returnTo: '/account'};
  const {returnTo} = pending, done = (result: ConnectResult) => {
    record(result === 'connected' ? 'instagram.connected' : 'instagram.failed', {ownerId, ...(result !== 'connected' && {code: result})});
    return {result, returnTo};
  };
  if (query.has('error')) return done(query.get('error') === 'access_denied' ? 'cancelled' : 'failed');
  const setup = instagramSetup(), code = query.get('code')?.replace(/#_$/, '');
  if (!setup.ready || !code) return done('failed');
  const {settings} = setup;
  try {
    const grant = await redeem(settings, code);
    if (SCOPES.some((scope) => !grant.scopes.includes(scope))) return done('permission');
    const me = await account(settings, grant.token).whoAmI();
    if (/personal/i.test(me.type)) return done('personal');
    await save(ownerId, settings, {userId: me.userId, appScopedId: me.appScopedId, username: me.username, type: me.type, token: grant.token, expiresAt: grant.expiresAt});
    return done('connected');
  } catch (error) {
    if (isDuplicate(error)) return done('taken');
    console.error(`[instagram connect] ${error instanceof InstagramError ? error.message : (error as Error).name}`);
    return done('failed');
  }
}

type Fresh = Pick<ConnectionDoc, 'userId' | 'appScopedId' | 'username' | 'type' | 'expiresAt'> & {token: string};
async function save(ownerId: string, settings: InstagramSettings, fresh: Fresh) {
  const at = new Date();
  await collections().connections.replaceOne({_id: ownerId}, {
    ...fresh, token: seal(fresh.token, settings.tokenKey, ownerId), practice: settings.practice, state: 'connected',
    renewAfter: new Date(at.getTime() + RENEW_EVERY), grantId: randomUUID(), connectedAt: at,
  }, {upsert: true});
  // Posts made for this same account carry on. Posts made for another one wait for a decision.
  await refreshPosting(ownerId);
}

export async function disconnect(ownerId: string) {
  const ended = await tx(async (session) => {
    const {posts, connections} = collections();
    if (await posts.countDocuments({ownerId, state: 'publishing'}, {session})) throw new Problematic(409, 'busy', 'A post is going out right now. Wait a minute for it to finish, then disconnect.');
    return (await connections.deleteOne({_id: ownerId}, {session})).deletedCount > 0;
  });
  if (ended) record('instagram.disconnected', {ownerId});
  await refreshPosting(ownerId);
}
/** Posts that would stop if this person disconnected. */
export const waitingPosts = (ownerId: string) => collections().posts.countDocuments({ownerId, state: {$in: ['scheduled', 'preparing']}});

/** Records that Instagram no longer accepts this sign-in, unless the person has signed in again since. */
export async function breakConnection(connection: Pick<ConnectionDoc, '_id' | 'grantId'>) {
  const {modifiedCount} = await collections().connections.updateOne({_id: connection._id, grantId: connection.grantId}, {$set: {state: 'reconnect', token: null}});
  if (modifiedCount) await refreshPosting(connection._id);
}

const SAYS: Record<'disconnected' | 'reconnect' | 'other-account', (username: string) => string> = {
  disconnected: (name) => `Instagram is not connected. Connect @${name} again, and this post can go ahead.`,
  reconnect: (name) => `Instagram needs you to sign in to @${name} again. Reconnect, and this post can go ahead.`,
  'other-account': (name) => `This post was approved for @${name}, but a different account is connected now. Reconnect @${name}, or choose to post to the connected account instead.`,
};
/** Why a post cannot go to the account it was approved for, or null. */
export function blockOf(post: Pick<PostDoc, 'destination'>, connection: ConnectionDoc | null): PostProblem | null {
  const {userId, username, practice} = post.destination;
  const code = !connection ? 'disconnected' : connection.userId !== userId || connection.practice !== practice ? 'other-account' : usable(connection) ? null : 'reconnect';
  return code && {code, message: SAYS[code](username)};
}

/** The connected account for a post, ready to use, or the reason there is none. */
export async function openFor(post: PostDoc): Promise<{api: ReturnType<typeof account>; connection: ConnectionDoc} | {problem: PostProblem}> {
  const connection = await collections().connections.findOne({_id: post.ownerId}), problem = blockOf(post, connection);
  if (problem) return {problem};
  const setup = instagramSetup();
  const token = setup.ready ? unseal(connection!.token!, setup.settings.tokenKey, post.ownerId) : null;
  if (!setup.ready || !token) {
    await breakConnection(connection!);
    return {problem: {code: 'reconnect', message: SAYS.reconnect(post.destination.username)}};
  }
  return {api: account(setup.settings, token), connection: connection!};
}

/** Renews connections that are due, one claim at a time so that two workers do not do the same one. */
export async function renewConnections() {
  const setup = instagramSetup(), {connections} = collections();
  if (!setup.ready) return;
  const {settings} = setup;
  for (;;) {
    const at = new Date();
    const due = await connections.findOneAndUpdate({state: 'connected', practice: settings.practice, renewAfter: {$lte: at}}, {$set: {renewAfter: new Date(at.getTime() + 3_600_000)}});
    if (!due) return;
    const token = due.token && due.expiresAt > at ? unseal(due.token, settings.tokenKey, due._id) : null;
    if (!token) { await breakConnection(due); continue; }
    try {
      const fresh = await renew(settings, token);
      await connections.updateOne({_id: due._id, grantId: due.grantId}, {$set: {
        token: seal(fresh.token, settings.tokenKey, due._id), expiresAt: fresh.expiresAt, renewAfter: new Date(Date.now() + RENEW_EVERY),
      }});
    } catch (error) {
      if (error instanceof InstagramError && error.fault === 'login') await breakConnection(due);
      // Anything else is tried again in an hour.
      else console.error(`[instagram renew] ${error instanceof InstagramError ? error.message : (error as Error).name}`);
    }
  }
}

const byMetaId = (userId: string) => ({$or: [{appScopedId: userId}, {userId}]});
/** Someone removed the app in their Instagram settings. */
export async function removedAtInstagram(userId: string) {
  for (const connection of await collections().connections.find(byMetaId(userId)).toArray()) await breakConnection(connection);
}
/** Someone asked Meta to have their Instagram data deleted here. Their own videos are not Instagram data, so they stay. */
export async function deleteInstagramData(userId: string): Promise<string> {
  await ready();
  const code = randomBytes(9).toString('hex');
  const forget = async (session: ClientSession) => {
    const {connections, posts, deletions} = collections();
    const found = await connections.find(byMetaId(userId), {session}).toArray();
    const ids = [userId, ...found.map((c) => c.userId)], owners = new Set(found.map((c) => c._id));
    for (const post of await posts.find({'destination.userId': {$in: ids}}, {session}).toArray()) owners.add(post.ownerId);
    const mine = {'destination.userId': {$in: ids}};
    await posts.updateMany({...mine, live: true}, {$set: {state: 'cancelled', live: false, workerId: null, leaseUntil: null}, $inc: {rev: 1}}, {session});
    await posts.updateMany(mine, {$set: {destination: {userId: '', username: '', practice: false}, uploadId: null, mediaId: null, permalink: null}}, {session});
    await connections.deleteMany({_id: {$in: found.map((c) => c._id)}}, {session});
    await deletions.insertOne({_id: code, at: new Date()}, {session});
    return owners;
  };
  for (const owner of await tx(forget)) await refreshPosting(owner);
  return code;
}
