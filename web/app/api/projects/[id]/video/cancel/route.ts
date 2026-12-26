import {z} from 'zod';
import {endpoint} from '@/lib/http';
import {projectView} from '@/lib/projects';
import {cancelVideo} from '@/lib/videos';

const body = z.object({jobId: z.string().max(60)});
export const POST = endpoint<typeof body, {id: string}>(body, async ({ownerId, params, body: {jobId}}) => {
  await cancelVideo(ownerId, params.id, jobId);
  return projectView(ownerId, params.id);
});
