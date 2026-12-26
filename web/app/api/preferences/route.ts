import {z} from 'zod';
import {endpoint} from '@/lib/http';
import {voice} from '@/lib/input';
import {savePreferredVoice} from '@/lib/projects';

export const PUT = endpoint(z.object({voice}), async ({ownerId, body}) => ({voice: (await savePreferredVoice(ownerId, body.voice)).voice}));
