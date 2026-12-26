import {endpoint} from '@/lib/http';
import {ideaMessage} from '@/lib/input';
import {brainstorm, ideaMessages} from '@/lib/projects';

export const maxDuration = 300;
type P = {id: string};
export const GET = endpoint<never, P>(null, ({ownerId, params}) => ideaMessages(ownerId, params.id));
export const POST = endpoint<typeof ideaMessage, P>(ideaMessage, ({ownerId, params, body}) => brainstorm(ownerId, params.id, body.text));
