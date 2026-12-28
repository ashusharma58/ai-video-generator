import {createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {derivedKey} from './settings';

/** Encrypts an access token for one person. Copied to another person's record, it cannot be read. */
export function seal(token: string, key: Buffer, ownerId: string): string {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(ownerId));
  const body = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}
/** Null when the key has changed or the value was altered. */
export function unseal(sealed: string, key: Buffer, ownerId: string): string | null {
  const [version, iv, tag, body] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || !body) return null;
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'), {authTagLength: 16}).setAAD(Buffer.from(ownerId)).setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([cipher.update(Buffer.from(body, 'base64url')), cipher.final()]).toString('utf8');
  } catch { return null; }
}

const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/** Reads what Meta sends when someone removes the app or asks for their data to be deleted. Null unless Meta signed it. */
export function readSignedRequest(signed: string, appSecret: string): {userId: string} | null {
  const [signature, payload] = signed.split('.', 2);
  if (!signature || !payload || !same(Buffer.from(signature, 'base64url'), createHmac('sha256', appSecret).update(payload).digest())) return null;
  try {
    const {algorithm, user_id: userId} = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return String(algorithm).toUpperCase() === 'HMAC-SHA256' && userId ? {userId: String(userId)} : null;
  } catch { return null; }
}

/** A pass that lets Instagram fetch the video of one post, for a limited time, without signing in. */
const sign = (body: string) => createHmac('sha256', derivedKey('media-pass')).update(body).digest('base64url');
export function mediaPass(postId: string, seconds: number): string {
  const body = `${postId}.${Math.floor(Date.now() / 1000) + seconds}`;
  return `${body}.${sign(body)}`;
}
export function readMediaPass(pass: string): string | null {
  const [postId, until, signature] = pass.split('.');
  if (!postId || !until || !signature || !same(Buffer.from(signature), Buffer.from(sign(`${postId}.${until}`)))) return null;
  return Number(until) * 1000 > Date.now() ? postId : null;
}
