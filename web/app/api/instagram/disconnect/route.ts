import {endpoint} from '@/lib/http';
import {disconnect, instagramView} from '@/lib/instagram/connection';

export const POST = endpoint(null, async ({ownerId}) => {
  await disconnect(ownerId);
  return instagramView(ownerId);
});
