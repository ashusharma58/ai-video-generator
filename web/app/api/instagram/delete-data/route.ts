import {deleteInstagramData} from '@/lib/instagram/connection';
import {appAddress} from '@/lib/instagram/settings';
import {aboutWhom} from '../signed';

/** The answer's shape is Meta's: an address where the person can check, and a code. */
export async function POST(request: Request) {
  const userId = await aboutWhom(request);
  if (!userId) return Response.json({error: 'unsigned'}, {status: 400});
  const code = await deleteInstagramData(userId);
  return Response.json({url: `${appAddress()}/instagram-deletion/${code}`, confirmation_code: code});
}
