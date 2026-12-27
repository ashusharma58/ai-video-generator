import {z} from 'zod';
import {endpoint} from '@/lib/http';
import {projectView} from '@/lib/projects';
import {startVideo} from '@/lib/videos';

const body = z.object({versionId: z.string().max(60)});
export const POST = endpoint<typeof body, {id: string}>(body, async ({ownerId, params, body: {versionId}}) => {
  await startVideo(ownerId, params.id, versionId);
  return projectView(ownerId, params.id);
});
