import {randomUUID} from 'node:crypto';
import type {z} from 'zod';
import {currentUser} from './session';

/** A failure whose message is safe and useful to show. */
export class Problematic extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
export const notFound = () => new Problematic(404, 'not-found', 'This project is not available.');
export const conflict = (message = 'This was changed in another tab.') => new Problematic(409, 'conflict', message);

const reply = (status: number, code: string, message: string) => Response.json({error: {code, message}}, {status});

/**
 * Wraps an endpoint: checks the session, refuses other sites, validates the body.
 * The owner always comes from the session, never from the request.
 */
export function endpoint<S extends z.ZodType = z.ZodNever, P = Record<string, never>>(
  schema: S | null,
  run: (call: {ownerId: string; body: z.infer<S>; params: P; url: URL; request: Request}) => Promise<unknown>,
) {
  return async (request: Request, context: {params: Promise<P>}): Promise<Response> => {
    try {
      if (request.method !== 'GET') {
        const site = request.headers.get('sec-fetch-site');
        if ((site && site !== 'same-origin') || !request.headers.get('content-type')?.startsWith('application/json')) {
          return reply(403, 'forbidden', 'This request did not come from the app.');
        }
      }
      const user = await currentUser();
      if (!user) return reply(401, 'signed-out', 'Your session has ended. Sign in to continue.');
      let body: unknown;
      if (schema) {
        const parsed = schema.safeParse(await request.json().catch(() => undefined));
        if (!parsed.success) return reply(400, 'invalid', parsed.error.issues[0]?.message ?? 'Check what you entered.');
        body = parsed.data;
      }
      const result = await run({ownerId: user.id, body: body as z.infer<S>, params: await context.params, url: new URL(request.url), request});
      if (result instanceof Response) return result;
      return Response.json(result ?? {ok: true}, {headers: {'cache-control': 'private, no-store'}});
    } catch (error) {
      if (error instanceof Problematic) return reply(error.status, error.code, error.message);
      const reference = randomUUID().slice(0, 8);
      console.error(`[${reference}] ${new URL(request.url).pathname}`, error instanceof Error ? error.stack : 'unknown error');
      return reply(500, 'server', `Something went wrong on our side. Try again. Reference ${reference}.`);
    }
  };
}
