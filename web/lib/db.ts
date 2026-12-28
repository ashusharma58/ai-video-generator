import {MongoClient, type ClientSession, type Db} from 'mongodb';
import type {EventDoc} from './events';
import type {AssetDoc, ConnectionDoc, ConnectStateDoc, DeletionDoc, MessageDoc, PostDoc, PreferenceDoc, ProjectDoc, VersionDoc, VideoDoc, VideoJobDoc, VoiceSampleDoc, WorkerDoc} from './records';

type Handle = {client: MongoClient; db: Db; ready?: Promise<unknown>};
// Next reloads modules in development; keep one connection pool per process.
const store = globalThis as typeof globalThis & {__nvMongo?: Handle};

function handle(): Handle {
  if (!store.__nvMongo) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error('Set MONGODB_URI. See web/.env.example.');
    const client = new MongoClient(uri);
    store.__nvMongo = {client, db: client.db()};
  }
  return store.__nvMongo;
}

export const mongo = () => handle();
export type AccessDoc = {_id: string; addedAt: Date};

export const collections = () => {
  const {db} = handle();
  return {
    projects: db.collection<ProjectDoc>('projects'),
    versions: db.collection<VersionDoc>('storyboardVersions'),
    messages: db.collection<MessageDoc>('ideaMessages'),
    jobs: db.collection<VideoJobDoc>('videoJobs'),
    videos: db.collection<VideoDoc>('videos'),
    assets: db.collection<AssetDoc>('assets'),
    workers: db.collection<WorkerDoc>('videoWorkers'),
    posts: db.collection<PostDoc>('instagramPosts'),
    connections: db.collection<ConnectionDoc>('instagramConnections'),
    connectStates: db.collection<ConnectStateDoc>('instagramConnectStates'),
    deletions: db.collection<DeletionDoc>('instagramDeletions'),
    /** Signs of life from whatever sends posts. */
    publishers: db.collection<WorkerDoc>('publishers'),
    voiceSamples: db.collection<VoiceSampleDoc>('voiceSamples'),
    events: db.collection<EventDoc>('events'),
    preferences: db.collection<PreferenceDoc>('preferences'),
    /** Approved emails, lower case. Only the operator command writes here. */
    access: db.collection<AccessDoc>('approvedEmails'),
  };
};

/** Creates the indexes that the consistency rules rely on. Safe to repeat. */
export function ready(): Promise<unknown> {
  const h = handle();
  h.ready ??= (async () => {
    const {projects, versions, messages, jobs, videos, assets, workers, posts, connections, connectStates, publishers, events} = collections();
    await Promise.all([
      projects.createIndex({ownerId: 1, updatedAt: -1, _id: -1}),
      versions.createIndex({projectId: 1, createdAt: -1}),
      versions.createIndex({ownerId: 1, createdAt: -1}),
      // At most one piece of writing at a time per project, even across tabs and servers.
      versions.createIndex({projectId: 1}, {name: 'oneInProgress', unique: true, partialFilterExpression: {state: 'planning'}}),
      messages.createIndex({projectId: 1, createdAt: 1}),
      messages.createIndex({ownerId: 1, createdAt: -1}),
      jobs.createIndex({projectId: 1}, {name: 'oneActive', unique: true, partialFilterExpression: {active: true}}),
      jobs.createIndex({active: 1, state: 1, createdAt: 1}),
      jobs.createIndex({projectId: 1, createdAt: -1}),
      jobs.createIndex({ownerId: 1, createdAt: -1}),
      videos.createIndex({projectId: 1, createdAt: -1}),
      assets.createIndex({projectId: 1}),
      assets.createIndex({doomed: 1}, {partialFilterExpression: {doomed: true}}),
      // One undecided or unfinished post per project, and one post per click.
      posts.createIndex({projectId: 1}, {name: 'oneLive', unique: true, partialFilterExpression: {live: true}}),
      posts.createIndex({ownerId: 1, requestId: 1}, {unique: true}),
      posts.createIndex({projectId: 1, createdAt: -1}),
      posts.createIndex({live: 1, notBefore: 1}),
      // An Instagram account belongs to one person here.
      connections.createIndex({userId: 1}, {name: 'oneOwner', unique: true}),
      connections.createIndex({renewAfter: 1}),
      connectStates.createIndex({expiresAt: 1}, {expireAfterSeconds: 0}),
      publishers.createIndex({seenAt: 1}, {expireAfterSeconds: 3600}),
      events.createIndex({projectId: 1, at: 1}),
      workers.createIndex({seenAt: 1}, {expireAfterSeconds: 3600}),
    ]);
  })().catch((error) => { h.ready = undefined; throw error; });
  return h.ready;
}

export async function tx<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  await ready();
  return handle().client.withSession((session) => session.withTransaction(() => work(session)));
}

export const isDuplicate = (error: unknown) => (error as {code?: number})?.code === 11000;
