import type {ClientSession} from 'mongodb';
import {collections} from './db';
import type {Stage} from './records';

/** The dashboard summary when nothing has gone wrong, worked out from the records themselves. */
export async function settledStage(projectId: string, session: ClientSession): Promise<Stage> {
  const {projects, versions, jobs, videos} = collections();
  if (await versions.countDocuments({projectId, state: 'planning'}, {session})) return 'writing';
  if (await jobs.countDocuments({projectId, active: true}, {session})) return 'making';
  const project = await projects.findOne({_id: projectId}, {session, projection: {activeVersionId: 1}});
  const active = project?.activeVersionId && await versions.findOne({_id: project.activeVersionId}, {session, projection: {state: 1}});
  if (!active) return 'idea';
  if (active.state !== 'approved') return 'review';
  return await videos.countDocuments({projectId, versionId: active._id, missing: false}, {session}) ? 'ready' : 'approved';
}
