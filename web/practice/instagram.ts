import {createHash, createHmac, randomBytes} from 'node:crypto';
import {createServer, type IncomingMessage, type ServerResponse} from 'node:http';
import type {AddressInfo} from 'node:net';

/**
 * A pretend Instagram, for trying the app and for its tests. It answers the same calls as Meta's
 * API, as Meta documents them, and downloads the video as Meta does. It shows that the app follows
 * those rules. It cannot show that Meta behaves as documented.
 */
export type PracticePost = {id: string; userId: string; caption: string; at: Date; ai: boolean; coverMs: number; bytes: number; sha256: string; video: Buffer};
type Upload = {id: string; userId: string; state: 'IN_PROGRESS' | 'FINISHED' | 'ERROR' | 'EXPIRED' | 'PUBLISHED'; subcode?: number; content: Omit<PracticePost, 'id' | 'at'>};
type MetaError = {status: number; code: number; subcode?: number};

const APP = {id: 'practice-app', secret: 'practice-secret'};
export const PEOPLE = [
  {key: 'maker', userId: '17840000000000001', scopedId: '9000000001', username: 'practice.maker', type: 'Media_Creator'},
  {key: 'school', userId: '17840000000000002', scopedId: '9000000002', username: 'practice.school', type: 'Business'},
  {key: 'personal', userId: '17840000000000003', scopedId: '9000000003', username: 'practice.personal', type: 'Personal'},
];
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title: string, body: string) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>body{font:16px/1.5 system-ui;max-width:640px;margin:40px auto;padding:0 20px;color:#201420}h1{font-size:1.6rem}a.choice{display:block;padding:14px 18px;margin:10px 0;border:1px solid #a898a6;border-radius:10px;color:inherit}video{width:240px;border-radius:12px;background:#eee}article{border-top:1px solid #ddd;padding:20px 0;white-space:pre-wrap}.note{background:#fff3d6;padding:12px 16px;border-radius:10px}</style>
<p class="note">Practice only. This is a page on your own computer, not Instagram. Nothing here reaches Instagram.</p>${body}`;

export async function startPracticeInstagram({port = 0, processingMs = 0, log = false} = {}) {
  const codes = new Map<string, {person: string; redirect: string; scopes: string}>(), revoked = new Set<string>();
  const uploads = new Map<string, Upload>(), posts: PracticePost[] = [], calls: string[] = [];
  /** Tests set these to make the next matching call go wrong. */
  const faults: {
    /** `lost-after`: it is published, but the answer never arrives. `lost-before`: neither happens. */
    publish?: 'lost-after' | 'lost-before' | 'caption-dropped' | MetaError; upload?: MetaError; status?: MetaError; processing?: {subcode: number}; renew?: MetaError; quota?: number;
    /** The upload keeps saying FINISHED although it has been published. */
    staleStatus?: boolean;
  } = {};
  let serial = 17_900_000_000_000_000n;
  const nextId = () => String(serial++);
  const token = (key: string) => `practice.${key}.${randomBytes(12).toString('hex')}`;
  const person = (query: URLSearchParams) => {
    const given = query.get('access_token') ?? '', found = PEOPLE.find((p) => p.key === given.split('.')[1]);
    if (!found || !given.startsWith('practice.') || revoked.has(given)) throw {status: 400, code: 190, subcode: 463} satisfies MetaError;
    return found;
  };
  const take = <K extends keyof typeof faults>(name: K) => { const fault = faults[name]; delete faults[name]; return fault; };

  async function download(upload: Upload, url: string) {
    try {
      const response = await fetch(url, {signal: AbortSignal.timeout(20_000)});
      if (!response.ok || !response.headers.get('content-type')?.startsWith('video/')) throw new Error();
      const video = Buffer.from(await response.arrayBuffer());
      Object.assign(upload.content, {video, bytes: video.length, sha256: createHash('sha256').update(video).digest('hex')});
      if (processingMs) await new Promise((done) => setTimeout(done, processingMs));
      const fault = take('processing');
      Object.assign(upload, fault ? {state: 'ERROR', subcode: fault.subcode} : {state: 'FINISHED'});
    } catch { Object.assign(upload, {state: 'ERROR', subcode: 2207052}); }
  }

  async function answer(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url!, 'http://practice'), query = url.searchParams;
    if (request.method === 'POST') {
      const parts: Buffer[] = [];
      for await (const part of request) parts.push(part as Buffer);
      for (const [name, value] of new URLSearchParams(Buffer.concat(parts).toString('utf8'))) query.set(name, value);
    }
    const json = (body: unknown, status = 200) => { response.writeHead(status, {'content-type': 'application/json'}).end(JSON.stringify(body)); };
    const html = (body: string) => { response.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(body); };
    const path = url.pathname.replace(/^\/v\d+\.\d+/, ''), route = `${request.method} ${path}`;
    calls.push(route);
    if (log) console.log(route);

    // Pages for people.
    if (route === 'GET /') return html(page('Practice posts', `<h1>Practice posts</h1>${posts.length ? '' : '<p>Nothing has been posted yet.</p>'}${[...posts].reverse().map(card).join('')}`));
    if (path.startsWith('/reel/')) {
      const post = posts.find((p) => path === `/reel/${p.id}/`);
      return post ? html(page('Practice post', `<h1>Practice post</h1>${card(post)}`)) : void response.writeHead(404).end();
    }
    if (path.startsWith('/video/')) {
      const post = posts.find((p) => path === `/video/${p.id}`);
      return void (post ? response.writeHead(200, {'content-type': 'video/mp4', 'content-length': post.video.length}).end(post.video) : response.writeHead(404).end());
    }
    if (route === 'GET /oauth/authorize') {
      const redirect = query.get('redirect_uri')!, back = (add: Record<string, string>) => {
        const to = new URL(redirect);
        for (const [name, value] of Object.entries({...add, state: query.get('state') ?? ''})) to.searchParams.set(name, value);
        return escape(`${to}#_`);
      };
      if (query.get('client_id') !== APP.id) return void response.writeHead(400).end();
      const scopes = query.get('scope')!, choice = (key: string, granted: string) => { const code = randomBytes(12).toString('hex'); codes.set(code, {person: key, redirect, scopes: granted}); return back({code}); };
      return html(page('Practice sign-in', `<h1>Choose an account to connect</h1>
        ${PEOPLE.map((p) => `<a class="choice" href="${choice(p.key, scopes)}">@${p.username} (${p.type === 'Personal' ? 'personal account, which cannot post' : 'professional account'})</a>`).join('')}
        <a class="choice" href="${choice('maker', scopes.split(',')[0])}">@practice.maker, without allowing posts</a>
        <a class="choice" href="${back({error: 'access_denied', error_reason: 'user_denied', error_description: 'The user denied your request'})}">Cancel</a>`));
    }

    // Tokens.
    if (route === 'POST /oauth/access_token') {
      const code = codes.get(query.get('code') ?? '');
      codes.delete(query.get('code') ?? '');
      if (!code || query.get('client_secret') !== APP.secret || code.redirect !== query.get('redirect_uri')) return json({error_type: 'OAuthException', code: 400, error_message: 'Invalid code'}, 400);
      return json({data: [{access_token: token(code.person), user_id: PEOPLE.find((p) => p.key === code.person)!.scopedId, permissions: code.scopes}]});
    }
    const lasting = (key: string) => ({access_token: token(key), token_type: 'bearer', expires_in: 5_183_944});
    if (route === 'GET /access_token') return json(lasting(person(query).key));
    if (route === 'GET /refresh_access_token') { const fault = take('renew'); if (fault) throw fault; return json(lasting(person(query).key)); }

    // The connected account.
    const me = person(query);
    if (route === 'GET /me') return json({data: [{id: me.scopedId, user_id: me.userId, username: me.username, account_type: me.type}]});
    if (route === `GET /${me.userId}/content_publishing_limit`) return json({data: [{quota_usage: faults.quota ?? posts.filter((p) => p.userId === me.userId).length, config: {quota_total: 50, quota_duration: 86_400}}]});
    if (route === `POST /${me.userId}/media`) {
      const fault = take('upload');
      if (fault) throw fault;
      if (query.get('media_type') !== 'REELS' || !query.get('video_url')) throw {status: 400, code: 100} satisfies MetaError;
      const upload: Upload = {id: nextId(), userId: me.userId, state: 'IN_PROGRESS', content: {
        userId: me.userId, caption: query.get('caption') ?? '', ai: query.get('is_ai_generated') === 'true', coverMs: Number(query.get('thumb_offset')), bytes: 0, sha256: '', video: Buffer.alloc(0),
      }};
      uploads.set(upload.id, upload);
      void download(upload, query.get('video_url')!);
      return json({id: upload.id});
    }
    if (route === `POST /${me.userId}/media_publish`) {
      const fault = take('publish'), upload = uploads.get(query.get('creation_id') ?? '');
      if (typeof fault === 'object') throw fault;
      if (fault === 'lost-before') return void request.socket.destroy();
      if (upload?.userId !== me.userId) throw {status: 400, code: 24, subcode: 2207006} satisfies MetaError;
      if (upload.state === 'IN_PROGRESS') throw {status: 400, code: 9007, subcode: 2207027} satisfies MetaError;
      if (upload.state !== 'FINISHED') throw {status: 400, code: 24, subcode: 2207008} satisfies MetaError;
      upload.state = 'PUBLISHED';
      const post = {...upload.content, id: nextId(), at: new Date(), ...(fault === 'caption-dropped' && {caption: ''})};
      posts.push(post);
      if (fault === 'lost-after') return void request.socket.destroy();
      return json({id: post.id, ...(fault === 'caption-dropped' && {config_issue: 'CAPTION_NOT_ATTACHED'})});
    }
    const about = (post: PracticePost) => ({id: post.id, caption: post.caption, timestamp: post.at.toISOString(), permalink: `http://localhost:${(server.address() as AddressInfo).port}/reel/${post.id}/`});
    if (route === `GET /${me.userId}/media`) return json({data: posts.filter((p) => p.userId === me.userId).reverse().slice(0, 10).map(about)});
    const id = path.slice(1), upload = uploads.get(id), post = posts.find((p) => p.id === id);
    if (request.method === 'GET' && upload?.userId === me.userId) {
      const fault = take('status');
      if (fault) throw fault;
      const state = faults.staleStatus && upload.state === 'PUBLISHED' ? 'FINISHED' : upload.state;
      return json({id, status_code: state, status: upload.subcode ? `Error: Media upload has failed with error code ${upload.subcode}` : state});
    }
    if (request.method === 'GET' && post?.userId === me.userId) return json(about(post));
    throw {status: 400, code: 24, subcode: 2207006} satisfies MetaError;
  }
  const card = (post: PracticePost) => `<article><video src="/video/${post.id}#t=${post.coverMs / 1000}" controls playsinline preload="metadata"></video>
<strong>@${PEOPLE.find((p) => p.userId === post.userId)!.username}</strong>${post.ai ? ' · AI info label' : ''}
${escape(post.caption) || '(no caption)'}</article>`;

  const server = createServer((request, response) => {
    answer(request, response).catch((error: Partial<MetaError>) => {
      if (!error.status) console.error(error);
      if (!response.headersSent) response.writeHead(error.status ?? 500, {'content-type': 'application/json'}).end(JSON.stringify({error: {message: 'Practice error', type: 'OAuthException', code: error.code ?? 1, error_subcode: error.subcode}}));
    });
  });
  // Reached by name, because browsers and Node can disagree about what "localhost" means.
  await new Promise<void>((done) => server.listen(port, done));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`, posts, uploads, faults, calls,
    revoke: (given: string) => revoked.add(given),
    /** What Meta sends when someone removes the app or asks for their data to be deleted. */
    signedRequest(userId: string, secret = APP.secret) {
      const payload = Buffer.from(JSON.stringify({algorithm: 'HMAC-SHA256', issued_at: Math.floor(Date.now() / 1000), user_id: userId})).toString('base64url');
      return `${createHmac('sha256', secret).update(payload).digest('base64url')}.${payload}`;
    },
    stop: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }),
  };
}
export type PracticeInstagram = Awaited<ReturnType<typeof startPracticeInstagram>>;
