import {z} from 'zod';
import {endpoint} from '@/lib/http';
import {beginConnect} from '@/lib/instagram/connection';
import {safeReturn} from '@/lib/session';

export const POST = endpoint(z.object({returnTo: z.string().max(200)}), ({ownerId, body}) => beginConnect(ownerId, safeReturn(body.returnTo)));
