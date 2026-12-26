import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {bundle} from '@remotion/bundler';
import {openBrowser, renderMedia, renderStill, selectComposition} from '@remotion/renderer';
import type {TimedScene} from '../timeline';

const exec = promisify(execFile);
const browserExecutable = process.env.BROWSER_EXECUTABLE;
const chromeMode = browserExecutable ? 'chrome-for-testing' : 'headless-shell';

/** Changes whenever the drawing code changes, so cached scenes never go stale. */
async function drawingVersion(): Promise<string> {
  const hash = createHash('sha256');
  for (const name of (await fs.readdir('src/video')).sort()) hash.update(await fs.readFile(path.join('src/video', name)));
  return hash.update(await fs.readFile('package-lock.json')).digest('hex');
}

export async function openStudio() {
  const serveUrl = await bundle({entryPoint: path.resolve('src/video/index.tsx')});
  const browser = await openBrowser('chrome', {browserExecutable, chromeMode});
  const select = (inputProps: Record<string, unknown>) => selectComposition({serveUrl, id: 'scene', inputProps, puppeteerInstance: browser, browserExecutable, chromeMode});
  return {
    still: async (timed: TimedScene, footnote: string, frame: number, output: string) => {
      const inputProps = {timed, footnote};
      await renderStill({serveUrl, composition: await select(inputProps), inputProps, frame, output, imageFormat: 'jpeg', jpegQuality: 88, puppeteerInstance: browser, browserExecutable, chromeMode});
    },
    scene: async (timed: TimedScene, footnote: string, output: string) => {
      const inputProps = {timed, footnote};
      await renderMedia({
        serveUrl, composition: await select(inputProps), inputProps, outputLocation: output, codec: 'h264', crf: 18, pixelFormat: 'yuv420p',
        colorSpace: 'bt709', imageFormat: 'jpeg', jpegQuality: 94, muted: true, concurrency: 4, puppeteerInstance: browser, browserExecutable, chromeMode,
      });
    },
    close: () => browser.close({silent: true}),
  };
}

/** Renders each scene, reusing any whose picture and timing are unchanged, then joins them. */
export async function renderVideo(scenes: TimedScene[], footnote: string, track: string, cache: string, output: string) {
  await fs.mkdir(cache, {recursive: true});
  const version = await drawingVersion();
  const jobs = scenes.map((timed) => ({
    timed, file: path.resolve(cache, `${createHash('sha256').update(JSON.stringify([version, footnote, timed])).digest('hex').slice(0, 24)}.mp4`),
  }));
  const have = new Set(await fs.readdir(cache));
  const missing = jobs.filter((j) => !have.has(path.basename(j.file)));
  if (missing.length) {
    const studio = await openStudio();
    try {
      for (const {timed, file} of missing) {
        const partial = file.replace(/\.mp4$/, '.partial.mp4');
        await studio.scene(timed, footnote, partial);
        await fs.rename(partial, file);
      }
    } finally {
      await studio.close();
    }
  }
  const list = `${output}.txt`;
  await fs.writeFile(list, jobs.map((j) => `file '${j.file}'`).join('\n'));
  await exec('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', track, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', output]);
  await fs.rm(list);
  return {rendered: missing.map((j) => j.timed.scene.id), reused: scenes.length - missing.length};
}
