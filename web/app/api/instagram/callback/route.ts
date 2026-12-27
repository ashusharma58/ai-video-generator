import {finishConnect} from '@/lib/instagram/connection';
import {appAddress} from '@/lib/instagram/settings';
import {currentUser} from '@/lib/session';

/** Where Instagram sends people back to. It counts only for the person who started, in the browser they started in. */
export async function GET(request: Request) {
  const user = await currentUser();
  const {result, returnTo} = await finishConnect(user?.id ?? null, new URL(request.url).searchParams);
  const back = new URL(returnTo, appAddress());
  back.searchParams.set('instagram', result);
  return new Response(null, {status: 303, headers: {location: back.toString(), 'cache-control': 'no-store'}});
}
