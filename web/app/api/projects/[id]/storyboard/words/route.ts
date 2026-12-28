import {endpoint} from '@/lib/http';
import {wordFix} from '@/lib/input';
import {projectView} from '@/lib/projects';
import {fixWord} from '@/lib/storyboards';

export const POST = endpoint<typeof wordFix, {id: string}>(wordFix, async ({ownerId, params, body}) => {
  await fixWord(ownerId, params.id, body);
  return projectView(ownerId, params.id);
});
