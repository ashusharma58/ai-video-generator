import type {ClientSession} from 'mongodb';
import {collections} from '../db';
import type {PostDoc, Posting} from '../records';
import {blockOf} from './connection';

/** Keeps the dashboard's one-word summary of a project's Instagram post in step with the records. */
export async function settlePosting(projectId: string, session?: ClientSession) {
  const {posts, projects, connections, videos} = collections();
  const live = await posts.findOne({projectId, live: true}, {session});
  const [last] = await posts.find({projectId, state: 'published'}, {session}).sort({publishedAt: -1}).limit(1).toArray();
  let posting: Posting | null = last ? 'published' : null;
  if (live) {
    const waiting = live.state === 'scheduled' || live.state === 'unknown';
    const stuck = waiting && (blockOf(live, await connections.findOne({_id: live.ownerId}, {session}))
      || (live.state === 'scheduled' && await videos.countDocuments({_id: live.videoId, missing: true}, {session})));
    posting = live.state === 'attention' || stuck ? 'attention' : live.state === 'scheduled' ? 'scheduled' : 'posting';
  }
  await projects.updateOne({_id: projectId}, {$set: {posting, publishedAt: last?.publishedAt ?? null}}, {session});
}
/** After a connection changes, every post that is waiting may have started or stopped being possible. */
export async function refreshPosting(ownerId: string) {
  const waiting = await collections().posts.find({ownerId, live: true}).project<Pick<PostDoc, 'projectId'>>({projectId: 1}).toArray();
  for (const {projectId} of waiting) await settlePosting(projectId);
}
