import {after} from 'next/server';
import {endpoint} from '@/lib/http';
import {narrationChange} from '@/lib/input';
import {projectView} from '@/lib/projects';
import {editNarration, runJob, startPlan} from '@/lib/storyboards';

// Writing continues after the response, within this limit. Inngest takes this over with video generation.
export const maxDuration = 300;
type P = {id: string};
export const POST = endpoint<never, P>(null, async ({ownerId, params}) => {
  const job = await startPlan(ownerId, params.id);
  if (job) after(() => runJob(job));
  return projectView(ownerId, params.id);
});
export const PATCH = endpoint<typeof narrationChange, P>(narrationChange, async ({ownerId, params, body}) => {
  await editNarration(ownerId, params.id, body);
  return projectView(ownerId, params.id);
});
