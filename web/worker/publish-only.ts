/** Only sends Instagram posts. For a small server without Chrome or ffmpeg: `npm run publisher`. `npm run worker` already includes this. */
import {mongo, ready} from '../lib/db';
import {publishLoop} from './publisher';

const closing = new AbortController();
for (const name of ['SIGINT', 'SIGTERM'] as const) process.once(name, () => closing.abort());
try {
  await ready();
  await publishLoop(closing.signal);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await mongo().client.close();
}
