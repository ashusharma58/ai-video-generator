import {randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {Readable} from 'node:stream';
import {AwsClient} from 'aws4fetch';

export type Delivery = {
  range: string | null; type: string;
  /** Set to download under this name instead of playing in the page. */
  downloadAs?: string;
};
/** Private files. Whoever calls `serve` must already have checked that the reader owns the file. */
export type Storage = {
  put(key: string, file: string, type: string): Promise<void>;
  /** Copies a stored file to `file`. False when there is none. */
  fetch(key: string, file: string): Promise<boolean>;
  remove(key: string): Promise<void>;
  has(key: string): Promise<boolean>;
  /** An address that anyone can download from until it runs out. Missing where the storage has no addresses of its own. */
  link?(key: string, type: string, seconds: number): Promise<string>;
  /** Null when the file is gone. */
  serve(key: string, delivery: Delivery): Promise<Response | null>;
};

/** Long enough to watch and seek through a video, short enough that a leaked address soon stops working. */
const LINK_SECONDS = 3600;
const disposition = (name?: string) => (name ? `attachment; filename="${name}"` : 'inline');
const gone = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';

/** Files in a folder on this computer, for development. */
export function folderStorage(root: string): Storage {
  const at = (key: string) => path.join(/* turbopackIgnore: true */ root, ...key.split('/'));
  return {
    async put(key, file) {
      const target = at(key), partial = `${target}.${randomUUID()}.partial`;
      await fs.mkdir(path.dirname(target), {recursive: true});
      await fs.copyFile(file, partial);
      await fs.rename(partial, target);
    },
    fetch: (key, file) => fs.copyFile(at(key), file).then(() => true, (error) => { if (gone(error)) return false; throw error; }),
    remove: (key) => fs.rm(at(key), {force: true}),
    has: (key) => fs.access(at(key)).then(() => true, (error) => { if (gone(error)) return false; throw error; }),
    async serve(key, {range, type, downloadAs}) {
      const file = at(key);
      const size = await fs.stat(file).then((s) => s.size, (error) => { if (gone(error)) return null; throw error; });
      if (size === null) return null;
      const headers: Record<string, string> = {
        'content-type': type, 'content-disposition': disposition(downloadAs), 'accept-ranges': 'bytes', 'cache-control': 'private, no-store',
      };
      const part = parseRange(range, size);
      if (part === 'unsatisfiable') return new Response(null, {status: 416, headers: {...headers, 'content-range': `bytes */${size}`}});
      const {start, end} = part ?? {start: 0, end: size - 1};
      const body = Readable.toWeb(createReadStream(file, {start, end})) as ReadableStream;
      return new Response(body, {status: part ? 206 : 200, headers: {
        ...headers, 'content-length': String(end - start + 1), ...(part && {'content-range': `bytes ${start}-${end}/${size}`}),
      }});
    },
  };
}

/** A single byte range, which is all that browsers ask of a video. Anything else gets the whole file. */
export function parseRange(header: string | null, size: number): {start: number; end: number} | 'unsatisfiable' | null {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;
  const [from, to] = [match[1], match[2]].map((n) => (n ? Number(n) : null));
  const start = from ?? Math.max(0, size - to!), end = from === null ? size - 1 : Math.min(to ?? size - 1, size - 1);
  if (from !== null && to !== null && to < from) return null;
  return start >= size || start > end ? 'unsatisfiable' : {start, end};
}

/** A private Cloudflare R2 bucket, through its S3 interface. */
export function bucketStorage(settings: {endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string}): Storage {
  const client = new AwsClient({accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey, service: 's3', region: 'auto', retries: 3});
  const at = (key: string) => `${settings.endpoint.replace(/\/$/, '')}/${settings.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const ask = async (key: string, init: RequestInit) => {
    const response = await client.fetch(at(key), {signal: AbortSignal.timeout(120_000), ...init});
    if (!response.ok && response.status !== 404) throw new Error(`Storage refused ${init.method ?? 'GET'} (HTTP ${response.status})`);
    return response;
  };
  const signed = async (key: string, seconds: number, type: string, shown: string) => {
    const url = new URL(at(key));
    url.searchParams.set('X-Amz-Expires', String(seconds));
    url.searchParams.set('response-content-type', type);
    url.searchParams.set('response-content-disposition', shown);
    return (await client.sign(url.toString(), {aws: {signQuery: true}})).url;
  };
  const has = async (key: string) => (await ask(key, {method: 'HEAD'})).ok;
  return {
    has,
    link: (key, type, seconds) => signed(key, seconds, type, disposition()),
    async put(key, file, type) {
      const {ok} = await ask(key, {method: 'PUT', body: await fs.readFile(file), headers: {'content-type': type}});
      if (!ok) throw new Error('The storage bucket does not exist');
    },
    async fetch(key, file) {
      const response = await ask(key, {});
      if (!response.ok) return false;
      await fs.writeFile(file, Buffer.from(await response.arrayBuffer()));
      return true;
    },
    async remove(key) { await ask(key, {method: 'DELETE'}); },
    async serve(key, {type, downloadAs}) {
      if (!await has(key)) return null;
      const location = await signed(key, LINK_SECONDS, type, disposition(downloadAs));
      return new Response(null, {status: 302, headers: {location, 'cache-control': 'private, no-store'}});
    },
  };
}

const NAMES = ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'] as const;
let instance: Storage | undefined;
export function storage(): Storage {
  if (instance) return instance;
  const [endpoint, bucket, accessKeyId, secretAccessKey] = NAMES.map((name) => process.env[name]);
  if (endpoint && bucket && accessKeyId && secretAccessKey) return (instance = bucketStorage({endpoint, bucket, accessKeyId, secretAccessKey}));
  const missing = NAMES.filter((name) => !process.env[name]);
  if (missing.length < NAMES.length) throw new Error(`R2 is only partly set up. Missing: ${missing.join(', ')}`);
  if (process.env.VERCEL) throw new Error('Set the R2 settings. Files saved on Vercel itself disappear.');
  return (instance = folderStorage(path.resolve(/* turbopackIgnore: true */ process.env.MEDIA_DIR || '.data/media')));
}
