import {z} from 'zod';
import {endpoint} from '@/lib/http';
import {approveVideo} from '@/lib/posts';
import {projectView} from '@/lib/projects';

const body = z.object({videoId: z.string().max(60)});
export const POST = endpoint<typeof body, {id: string}>(body, async ({ownerId, params, body: {videoId}}) => {
  await approveVideo(ownerId, params.id, videoId);
  return projectView(ownerId, params.id);
});
