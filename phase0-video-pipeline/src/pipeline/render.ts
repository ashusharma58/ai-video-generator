import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import {bundle} from '@remotion/bundler';
import {makeCancelSignal, openBrowser, renderMedia, renderStill, selectComposition} from '@remotion/renderer';
import {VERSION} from 'remotion/version';
import type {TimedScene} from '../timeline';
import type {ClipCache} from './cache';

const exec = promisify(execFile);
const DRAWING = path.resolve(import.meta.dirname, '../video');
const browserExecutable = process.env.BROWSER_EXECUTABLE || undefined;
const chromeMode = browserExecutable ? 'chrome-for-testing' : 'headless-shell';

/** Changes whenever the drawing code changes, so cached scenes never go stale. */
async function drawingVersion(): Promise<string> {
  const hash = createHash('sha256');
  for (const name of (await fs.readdir(DRAWING)).sort()) hash.update(await fs.readFile(path.join(DRAWING, name)));
  return hash.update(VERSION).digest('hex');
}

export async function openStudio() {
  const serveUrl = await bundle({entryPoint: path.join(DRAWING, 'index.tsx')});
  const browser = await openBrowser('chrome', {browserExecutable, chromeMode});
  const select = (inputProps: Record<string, unknown>) => selectComposition({serveUrl, id: 'scene', inputProps, puppeteerInstance: browser, browserExecutable, chromeMode});
  return {
    still: async (timed: TimedScene, footnote: string, frame: number, output: string) => {
      const inputProps = {timed, footnote};
      await renderStill({serveUrl, composition: await select(inputProps), inputProps, frame, output, imageFormat: 'jpeg', jpegQuality: 88, puppeteerInstance: browser, browserExecutable, chromeMode});
    },
    scene: async (timed: TimedScene, footnote: string, output: string, signal?: AbortSignal) => {
      const inputProps = {timed, footnote};
      const {cancelSignal, cancel} = makeCancelSignal();
      signal?.addEventListener('abort', cancel, {once: true});
      await renderMedia({
        serveUrl, composition: await select(inputProps), inputProps, outputLocation: output, codec: 'h264', crf: 18, pixelFormat: 'yuv420p',
        colorSpace: 'bt709', imageFormat: 'jpeg', jpegQuality: 94, muted: true, concurrency: 4, cancelSignal, puppeteerInstance: browser, browserExecutable, chromeMode,
      });
    },
    close: () => browser.close({silent: true}),
  };
}

type RenderOptions = {
  scenes: TimedScene[]; footnote: string; track: string; cache: ClipCache; output: string;
  /** Called with how many scenes are drawn, starting with the reused ones. */
  onProgress?: (done: number, total: number) => void; signal?: AbortSignal;
};

/** Renders each scene, reusing any whose picture and timing are unchanged, then joins them. */
export async function renderVideo({scenes, footnote, track, cache, output, onProgress, signal}: RenderOptions) {
  const version = await drawingVersion();
  const jobs = await Promise.all(scenes.map(async (timed) => {
    const name = `${createHash('sha256').update(JSON.stringify([version, footnote, timed])).digest('hex').slice(0, 24)}.mp4`;
    return {timed, name, file: await cache.find(name)};
  }));
  const missing = jobs.filter((j) => !j.file);
  onProgress?.(jobs.length - missing.length, jobs.length);
  if (missing.length) {
    const temp = await fs.mkdtemp(path.join(tmpdir(), 'scenes-'));
    const studio = await openStudio();
    try {
      for (const [i, job] of missing.entries()) {
        signal?.throwIfAborted();
        const clip = path.join(temp, job.name);
        await studio.scene(job.timed, footnote, clip, signal);
        job.file = await cache.add(job.name, clip);
        await fs.rm(clip, {force: true});
        onProgress?.(jobs.length - missing.length + i + 1, jobs.length);
      }
    } finally {
      await studio.close();
      await fs.rm(temp, {recursive: true, force: true});
    }
  }
  const list = `${output}.txt`;
  await fs.writeFile(list, jobs.map((j) => `file '${j.file!.replaceAll("'", "'\\''")}'`).join('\n'));
  // Instagram takes AAC up to 128 kbps and asks for files without edit lists.
  await exec('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', track, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-use_editlist', '0', '-movflags', '+faststart+negative_cts_offsets', output], {signal});
  await fs.rm(list);
  return {rendered: missing.map((j) => j.timed.scene.id), reused: scenes.length - missing.length};
}
