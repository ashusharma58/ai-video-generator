import {endpoint} from '@/lib/http';
import {newPost} from '@/lib/input';
import {createPost} from '@/lib/posts';
import {projectView} from '@/lib/projects';

export const POST = endpoint<typeof newPost, {id: string}>(newPost, async ({ownerId, params, body: {requestId, ...ask}}) => {
  await createPost(ownerId, params.id, requestId, ask);
  return projectView(ownerId, params.id);
});
