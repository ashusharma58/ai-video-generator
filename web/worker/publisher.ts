import {hostname} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {collections} from '../lib/db';
import {renewConnections} from '../lib/instagram/connection';
import {instagramSetup} from '../lib/instagram/settings';
import {advance, claimPost} from '../lib/publish-queue';

const LOOK_EVERY_MS = 2_000, BEAT_MS = 10_000, RENEW_EVERY_MS = 10 * 60_000, AT_ONCE = 4;

/** Sends due posts and keeps Instagram connections alive until told to stop. Posts live in the database, so any number of these can run. */
export async function publishLoop(closing: AbortSignal) {
  const id = `${hostname()}-${process.pid}-${Date.now()}`, {publishers} = collections();
  const seen = () => publishers.updateOne({_id: id}, {$set: {seenAt: new Date()}}, {upsert: true}).catch(() => {});
  const problem = (error: unknown) => console.error(`[publisher] ${(error as Error).name}: ${(error as Error).message.split('\n')[0]}`);
  const rest = (ms: number) => wait(ms, undefined, {signal: closing}).catch(() => {});
  await seen();
  const alive = setInterval(seen, BEAT_MS);
  const setup = instagramSetup();
  console.log(setup.ready ? `Ready to post to ${setup.settings.practice ? 'the practice Instagram' : 'Instagram'}.` : `Not posting: ${setup.why}`);

  const send = async (lane: number) => {
    while (!closing.aborted) {
      try {
        const post = await claimPost(`${id}-${lane}`);
        // A step that has begun is always finished, even while closing.
        if (post) { await advance(post); continue; }
      } catch (error) { problem(error); }
      await rest(LOOK_EVERY_MS);
    }
  };
  const renew = async () => {
    while (!closing.aborted) { await renewConnections().catch(problem); await rest(RENEW_EVERY_MS); }
  };
  await Promise.all([renew(), ...Array.from({length: AT_ONCE}, (_, lane) => send(lane))]);
  clearInterval(alive);
  await publishers.deleteOne({_id: id});
}
