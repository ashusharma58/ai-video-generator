import {endpoint, Problematic} from '@/lib/http';
import {voice} from '@/lib/input';
import {serveSample} from '@/lib/voice-samples';

export const GET = endpoint<never, {voice: string}>(null, async ({params, request}) => {
  const chosen = voice.safeParse(params.voice);
  const response = chosen.success ? await serveSample(chosen.data, request.headers.get('range')) : null;
  if (!response) throw new Problematic(404, 'not-found', 'There is no sample of this narrator yet.');
  return response;
});
