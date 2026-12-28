import {callbackAddress, type InstagramSettings} from './settings';

// Meta's Instagram API with Instagram Login. Everything Meta-specific is in this file, so that
// moving to its newer Unified Login changes one place.
const VERSION = 'v26.0', TIMEOUT_MS = 20_000;
export const SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'];

export type Fault =
  | 'network'      // no answer, so nobody knows what happened
  | 'server'       // Instagram had a problem of its own
  | 'busy'         // too many requests for now
  | 'login'        // the connection no longer works
  | 'daily-limit'
  | 'restricted'   // Instagram has limited this account
  | 'not-ready'    // still processing
  | 'expired'      // the upload is gone and has to be made again
  | 'fetch'        // Instagram could not download the video
  | 'rejected';    // it will not accept this video or caption

export class InstagramError extends Error {
  constructor(readonly fault: Fault, readonly code: number | null = null, readonly subcode: number | null = null, readonly status = 0) {
    super(`Instagram ${fault} (HTTP ${status}, code ${code ?? '-'}/${subcode ?? '-'})`);
  }
}

/** Sorts Meta's error numbers by what can be done about them. Subcodes say more, so they go first. */
export function faultOf(code: number | null, subcode: number | null, status: number): Fault {
  switch (subcode) {
    case 2207027: return 'not-ready';
    case 2207042: return 'daily-limit';
    case 2207050: case 2207051: return 'restricted';
    case 2207006: case 2207008: case 2207020: return 'expired';
    case 2207003: case 2207052: return 'fetch';
    case 2207001: case 2207032: case 2207053: return 'server';
    case 2207004: case 2207005: case 2207009: case 2207010: case 2207023: case 2207026: case 2207040: case 2207057: return 'rejected';
  }
  if (code === null) return status >= 500 || status === 0 ? 'server' : status === 429 ? 'busy' : status === 401 ? 'login' : 'rejected';
  if (code === 190 || code === 102 || code === 10 || code === 3 || (code >= 200 && code <= 299)) return 'login';
  if ([4, 17, 32, 341, 613].includes(code) || (code >= 80_000 && code <= 80_014)) return 'busy';
  if (code === 368 || code === 25) return 'restricted';
  if (code === 9) return 'daily-limit';
  if (code === 9007) return 'not-ready';
  if (code === 9004) return 'fetch';
  if (code === 24) return 'expired';
  if (code === 1 || code === 2 || code < 0 || status >= 500) return 'server';
  return 'rejected';
}

type Json = Record<string, unknown>;
async function ask(url: string, form?: Record<string, string>): Promise<Json> {
  let response: Response, body: Json;
  try {
    response = await fetch(url, {
      method: form ? 'POST' : 'GET', body: form && new URLSearchParams(form), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    body = await response.json() as Json;
  } catch (error) {
    // An answer that is not JSON comes from something in between, so it says nothing about the outcome.
    // The address can hold a token, so the original error is not passed on.
    throw new InstagramError('network', null, null, error instanceof SyntaxError ? response!.status : 0);
  }
  if (response.ok && !body.error) return body;
  const detail = (typeof body.error === 'object' && body.error ? body.error : {}) as Json;
  const number = (value: unknown) => (Number.isFinite(Number(value)) && value !== undefined && value !== null ? Number(value) : null);
  const code = number(detail.code ?? body.code), subcode = number(detail.error_subcode);
  throw new InstagramError(faultOf(code, subcode, response.status), code, subcode, response.status);
}
/** Some answers arrive as `{data: [{…}]}` and some without the wrapping. */
const first = (body: Json): Json => (Array.isArray(body.data) ? (body.data[0] ?? {}) as Json : body);
const text = (value: unknown) => {
  if (typeof value !== 'string' && typeof value !== 'number') throw new InstagramError('server');
  return String(value);
};

export function loginAddress(settings: InstagramSettings, state: string): string {
  const url = new URL(`${settings.hosts.login}/oauth/authorize`);
  // Asking again each time lets someone pick a different account from the one they are signed in to.
  const query = {client_id: settings.appId, redirect_uri: callbackAddress(), response_type: 'code', scope: SCOPES.join(','), state, force_reauth: 'true'};
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  return url.toString();
}

export type Grant = {token: string; expiresAt: Date; scopes: string[]};
const lifetime = (body: Json) => new Date(Date.now() + (Number(body.expires_in) || 60 * 86_400) * 1000);

/** Turns the one-time code into a connection that lasts 60 days. */
export async function redeem({hosts, appId, appSecret}: InstagramSettings, code: string): Promise<Grant> {
  const short = first(await ask(`${hosts.token}/oauth/access_token`, {
    client_id: appId, client_secret: appSecret, grant_type: 'authorization_code', redirect_uri: callbackAddress(), code,
  }));
  const granted = Array.isArray(short.permissions) ? short.permissions.map(String) : String(short.permissions ?? '').split(',');
  const long = await ask(`${hosts.graph}/access_token?${new URLSearchParams({grant_type: 'ig_exchange_token', client_secret: appSecret, access_token: text(short.access_token)})}`);
  return {token: text(long.access_token), expiresAt: lifetime(long), scopes: granted.map((s) => s.trim()).filter(Boolean)};
}
export async function renew({hosts}: InstagramSettings, token: string): Promise<Pick<Grant, 'token' | 'expiresAt'>> {
  const body = await ask(`${hosts.graph}/refresh_access_token?${new URLSearchParams({grant_type: 'ig_refresh_token', access_token: token})}`);
  return {token: text(body.access_token), expiresAt: lifetime(body)};
}

/** The calls made on behalf of one connected account. */
export function account({hosts}: Pick<InstagramSettings, 'hosts'>, token: string) {
  const get = (path: string, query: Record<string, string> = {}) => ask(`${hosts.graph}/${VERSION}/${path}?${new URLSearchParams({...query, access_token: token})}`);
  const post = (path: string, form: Record<string, string>) => ask(`${hosts.graph}/${VERSION}/${path}`, {...form, access_token: token});
  return {
    async whoAmI() {
      const me = first(await get('me', {fields: 'id,user_id,username,account_type'}));
      return {appScopedId: text(me.id ?? me.user_id), userId: text(me.user_id), username: text(me.username), type: String(me.account_type ?? '')};
    },
    /** True when Instagram says this account cannot post any more today. */
    async atDailyLimit(userId: string): Promise<boolean> {
      const {quota_usage: used, config} = first(await get(`${userId}/content_publishing_limit`, {fields: 'quota_usage,config'}));
      return Number(used) >= (Number((config as Json | undefined)?.quota_total) || 50);
    },
    async upload(userId: string, video: {url: string; caption: string; coverMs: number}): Promise<string> {
      return text((await post(`${userId}/media`, {
        media_type: 'REELS', video_url: video.url, caption: video.caption, thumb_offset: String(video.coverMs), share_to_feed: 'true',
        // The narration is always AI-generated, and Meta asks for that to be disclosed.
        is_ai_generated: 'true',
      })).id);
    },
    async uploadStatus(uploadId: string): Promise<{state: string; subcode: number | null}> {
      const body = await get(uploadId, {fields: 'status_code,status'});
      return {state: text(body.status_code), subcode: Number(String(body.status ?? '').match(/\b22\d{5}\b/)?.[0]) || null};
    },
    /** The one call that puts something in public. */
    async publish(userId: string, uploadId: string): Promise<{mediaId: string; captionMissing: boolean}> {
      const body = await post(`${userId}/media_publish`, {creation_id: uploadId});
      // Without an id this is no proof of anything, so it counts as no answer.
      if (typeof body.id !== 'string' && typeof body.id !== 'number') throw new InstagramError('network');
      return {mediaId: String(body.id), captionMissing: JSON.stringify(body.config_issue ?? '').includes('CAPTION_NOT_ATTACHED')};
    },
    async permalink(mediaId: string): Promise<string | null> {
      const {permalink} = await get(mediaId, {fields: 'permalink'});
      return typeof permalink === 'string' && permalink.startsWith('http') ? permalink : null;
    },
    async recent(userId: string): Promise<{id: string; caption: string; permalink: string | null; at: Date}[]> {
      const {data} = await get(`${userId}/media`, {fields: 'id,caption,permalink,timestamp', limit: '10'});
      return (Array.isArray(data) ? data as Json[] : []).map((m) => ({
        id: text(m.id), caption: String(m.caption ?? ''), permalink: typeof m.permalink === 'string' ? m.permalink : null, at: new Date(String(m.timestamp)),
      }));
    },
  };
}
