import {z} from 'zod';
import {record} from '@/lib/events';
import {endpoint} from '@/lib/http';
import {ownedProject} from '@/lib/projects';
import {ownedVideo} from '@/lib/videos';

/** The two things only the browser knows. Everything else is noted where it happens. */
const body = z.discriminatedUnion('name', [z.object({name: z.literal('topic.selected')}), z.object({name: z.literal('video.previewed'), videoId: z.string().max(60)})]);
export const POST = endpoint<typeof body, {id: string}>(body, async ({ownerId, params: {id: projectId}, body: event}) => {
  if (event.name === 'video.previewed') {
    const {_id: videoId, versionId} = await ownedVideo(ownerId, projectId, event.videoId);
    record(event.name, {ownerId, projectId, versionId, videoId});
  } else {
    await ownedProject(ownerId, projectId);
    record(event.name, {ownerId, projectId});
  }
});
