import {endpoint} from '@/lib/http';
import {narratorChange} from '@/lib/input';
import {projectView} from '@/lib/projects';
import {changeNarrator} from '@/lib/storyboards';

export const POST = endpoint<typeof narratorChange, {id: string}>(narratorChange, async ({ownerId, params, body}) => {
  await changeNarrator(ownerId, params.id, body);
  return projectView(ownerId, params.id);
});
