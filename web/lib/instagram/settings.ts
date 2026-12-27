import {createHmac} from 'node:crypto';

/**
 * How this copy of the app reaches Instagram. `practice` is a pretend Instagram on this
 * computer (`npm run practice:instagram`). Nothing sent to it leaves the machine.
 */
export type InstagramSettings = {
  appId: string; appSecret: string; tokenKey: Buffer; practice: boolean;
  hosts: {login: string; token: string; graph: string};
};
export type Setup = {ready: true; settings: InstagramSettings} | {ready: false; why: string};

const NAMES = ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET', 'INSTAGRAM_TOKEN_KEY'] as const;
const isLocal = (address: string) => {
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(address).hostname); } catch { return false; }
};
export const appAddress = () => (process.env.BETTER_AUTH_URL ?? 'http://localhost:3000').replace(/\/$/, '');
export const callbackAddress = () => `${appAddress()}/api/instagram/callback`;
/** A key for one purpose, so that a value made for one place is worthless in another. */
export const derivedKey = (purpose: string) => {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error('Set BETTER_AUTH_SECRET. See web/.env.example.');
  return createHmac('sha256', secret).update(purpose).digest();
};

export function instagramSetup(): Setup {
  const practice = process.env.INSTAGRAM_PRACTICE_URL?.replace(/\/$/, '');
  if (practice) {
    if (!isLocal(practice) || !isLocal(appAddress())) return {ready: false, why: 'Practice mode only works when everything runs on this computer.'};
    return {ready: true, settings: {appId: 'practice-app', appSecret: 'practice-secret', tokenKey: derivedKey('practice-tokens'), practice: true, hosts: {login: practice, token: practice, graph: practice}}};
  }
  const [appId, appSecret, key] = NAMES.map((name) => process.env[name]);
  const missing = NAMES.filter((name) => !process.env[name]);
  if (missing.length === NAMES.length) return {ready: false, why: 'Instagram is not set up in this copy of the app yet.'};
  if (missing.length) return {ready: false, why: `Instagram is only partly set up. Missing: ${missing.join(', ')}.`};
  const tokenKey = Buffer.from(key!, 'base64');
  if (tokenKey.length !== 32) return {ready: false, why: 'INSTAGRAM_TOKEN_KEY has to be 32 random bytes in base64.'};
  if (!appAddress().startsWith('https://') || isLocal(appAddress())) return {ready: false, why: 'Instagram can only work with an app that has a public https address. Set BETTER_AUTH_URL to it.'};
  return {ready: true, settings: {appId: appId!, appSecret: appSecret!, tokenKey, practice: false,
    hosts: {login: 'https://www.instagram.com', token: 'https://api.instagram.com', graph: 'https://graph.instagram.com'}}};
}
