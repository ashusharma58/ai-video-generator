import {after} from 'next/server';
import {endpoint} from '@/lib/http';
import {revisionRequest} from '@/lib/input';
import {projectView} from '@/lib/projects';
import {runJob, startRevision} from '@/lib/storyboards';

export const maxDuration = 300;
export const POST = endpoint<typeof revisionRequest, {id: string}>(revisionRequest, async ({ownerId, params, body}) => {
  const job = await startRevision(ownerId, params.id, body);
  if (job) after(() => runJob(job));
  return projectView(ownerId, params.id);
});
