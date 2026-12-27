/** A pretend Instagram on this computer, for trying the Publish step. Posts are kept until it stops. */
import {startPracticeInstagram} from '../practice/instagram';

const practice = await startPracticeInstagram({port: Number(process.env.PRACTICE_PORT ?? 3999), processingMs: 4_000, log: true});
console.log(`The practice Instagram is at ${practice.url}\nTo use it, put INSTAGRAM_PRACTICE_URL=${practice.url} in web/.env.local and restart the app and the worker.\nPress Ctrl+C to stop it.`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void practice.stop());
