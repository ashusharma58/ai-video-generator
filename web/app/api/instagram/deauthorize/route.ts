import {removedAtInstagram} from '@/lib/instagram/connection';
import {aboutWhom} from '../signed';

export async function POST(request: Request) {
  const userId = await aboutWhom(request);
  if (!userId) return Response.json({error: 'unsigned'}, {status: 400});
  await removedAtInstagram(userId);
  return Response.json({ok: true});
}
