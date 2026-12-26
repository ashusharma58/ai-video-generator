import {endpoint} from '@/lib/http';
import {pin} from '@/lib/input';
import {projectView} from '@/lib/projects';
import {approveVersion} from '@/lib/storyboards';

export const POST = endpoint<typeof pin, {id: string}>(pin, async ({ownerId, params, body}) => {
  await approveVersion(ownerId, params.id, body);
  return projectView(ownerId, params.id);
});
