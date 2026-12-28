import {endpoint} from '@/lib/http';
import {postAction} from '@/lib/input';
import {cancelPost, changePost, recheckPost, settleByHand} from '@/lib/posts';
import {projectView} from '@/lib/projects';

export const POST = endpoint<typeof postAction, {id: string; postId: string}>(postAction, async ({ownerId, params: {id, postId}, body}) => {
  if (body.action === 'change') await changePost(ownerId, id, postId, body.rev, body);
  else if (body.action === 'cancel') await cancelPost(ownerId, id, postId);
  else if (body.action === 'recheck') await recheckPost(ownerId, id, postId);
  else await settleByHand(ownerId, id, postId, body.posted);
  return projectView(ownerId, id);
});
