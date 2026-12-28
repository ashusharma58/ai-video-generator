import {randomUUID} from 'node:crypto';
import {collections} from './db';

export type EventName =
  | 'project.created' | 'ideas.asked' | 'topic.selected'
  | 'storyboard.requested' | 'storyboard.completed' | 'storyboard.failed' | 'storyboard.approved' | 'revision.requested' | 'revision.completed' | 'revision.failed'
  | 'video.requested' | 'video.stage' | 'video.ready' | 'video.failed' | 'video.cancelled' | 'video.previewed' | 'video.downloaded' | 'video.approved'
  | 'instagram.started' | 'instagram.connected' | 'instagram.failed' | 'instagram.disconnected'
  | 'post.requested' | 'post.scheduled' | 'post.changed' | 'post.cancelled' | 'post.published' | 'post.failed' | 'post.unknown';
/** Ids and short codes only. Never put a creator's words in here. */
export type EventIds = {ownerId: string; /** Missing for what belongs to the person, such as their Instagram connection. */ projectId?: string; versionId?: string; videoId?: string; jobId?: string; postId?: string; code?: string};
export type EventDoc = {_id: string; name: EventName; at: Date} & EventIds;

/** Notes that something happened, for judging quality in internal testing (PRD 12). It never holds up or fails the work itself. */
export function record(name: EventName, ids: EventIds) {
  const event: EventDoc = {_id: randomUUID(), name, at: new Date(), ...ids};
  collections().events.insertOne(event, {ignoreUndefined: true}).catch((error) => console.error(`[event ${name}] ${(error as Error).name}`));
}
