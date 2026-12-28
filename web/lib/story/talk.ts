import type {TalkEntry, VersionDoc} from '../records';

type Logged = Pick<VersionDoc, '_id' | 'origin' | 'state' | 'number' | 'request' | 'sceneId' | 'summary' | 'problem' | 'createdAt'>;

/** The requests made about the current storyboard and what came of each, oldest first. `log` is newest first. */
export function conversation(log: Logged[]): TalkEntry[] {
  // A storyboard written afresh from the idea starts a new conversation.
  const start = log.findIndex((v) => v.origin === 'plan' && v.number !== null);
  return (start < 0 ? log : log.slice(0, start)).filter((v) => v.origin !== 'plan').reverse().map((v) => ({
    id: v._id, request: v.request, sceneId: v.sceneId, number: v.number, createdAt: v.createdAt.toISOString(),
    state: v.state === 'planning' ? 'working' : v.state !== 'failed' ? 'done' : v.problem?.code === 'question' ? 'question' : 'failed',
    reply: v.state === 'failed' ? v.problem?.message ?? '' : v.summary,
  }));
}
