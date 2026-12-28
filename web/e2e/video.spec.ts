import {execFileSync, spawn, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {expect, test, type Page} from '@playwright/test';
import {env} from '../playwright.config';

// Makes real videos with the stand-in voice, so it takes several minutes. Skipped until `npm run voice` has been run.
const installed = Boolean(process.env.STANDIN_PYTHON) || existsSync('.data/voice/models/voices-v1.0.bin');
test.skip(!installed, 'The stand-in voice is not installed');
test.describe.configure({mode: 'serial', timeout: 15 * 60_000});

const run = Date.now(), password = 'mango-cooler-summer';
const shot = (page: Page, name: string) => process.env.SHOTS ? page.screenshot({path: `${process.env.SHOTS}/${name}.png`, fullPage: true}) : undefined;
let worker: ChildProcess | undefined, log = '';
function startWorker() {
  worker = spawn(process.execPath, ['--import', 'tsx', 'worker/index.ts'], {env: {...process.env, ...env}});
  for (const stream of [worker.stdout!, worker.stderr!]) stream.on('data', (d) => { log += d; process.stdout.write(d); });
}
const stopWorker = (signal: NodeJS.Signals) => new Promise<void>((done) => {
  if (!worker || worker.exitCode !== null) return done();
  worker.once('exit', () => done());
  worker.kill(signal);
});
test.afterAll(() => stopWorker('SIGTERM'));

const probe = (file: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], {encoding: 'utf8'}));

test('an approved storyboard becomes a video that plays, downloads and can be changed', async ({browser}) => {
  const email = `maya-${run}@example.com`;
  const link = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/access.ts', 'add', email, 'Maya'], {env: {...process.env, ...env}, encoding: 'utf8'}).match(/http\S+/)![0];
  const context = await browser.newContext({viewport: {width: 1360, height: 900}, extraHTTPHeaders: {'x-forwarded-for': `10.9.${run % 250}.1`}});
  let page = await context.newPage();
  await page.goto(link);
  await page.getByLabel('New password').fill(password);
  await page.getByLabel('Same password again').fill(password);
  await page.getByRole('button', {name: 'Save password'}).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', {name: 'Sign in'}).click();
  await page.getByRole('button', {name: 'What happens when you pay by UPI?'}).click();
  await page.getByRole('button', {name: 'Create storyboard'}).click();
  await page.getByRole('button', {name: 'Approve and make video'}).click();
  await expect(page.getByText('nothing is running to make it')).toBeVisible();
  const address = page.url();

  // Nobody is watching, and the worker is killed part of the way through.
  startWorker();
  await expect(page.getByText(/[2-9] of 7 scenes drawn/)).toBeVisible({timeout: 6 * 60_000});
  await shot(page, 'video-making');
  await page.close();
  await stopWorker('SIGKILL');
  startWorker();
  await expect.poll(() => log, {timeout: 8 * 60_000, intervals: [2_000]}).toMatch(/attempt 2[\s\S]*ready:/);

  page = await context.newPage();
  await page.goto(address);
  await expect(page.getByRole('heading', {name: 'Your video is ready'})).toBeVisible();
  await expect(page.getByText('Draft with a stand-in script and voice')).toBeVisible();
  const player = page.locator('video');
  await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(1);
  const seen = await player.evaluate((v: HTMLVideoElement) => ({seconds: v.duration, size: [v.videoWidth, v.videoHeight]}));
  expect(seen.size).toEqual([1080, 1920]);
  expect(seen.seconds).toBeGreaterThanOrEqual(60);
  expect(seen.seconds).toBeLessThanOrEqual(90.05);
  await page.getByText('Jump to a scene').click();
  await page.locator('.jumps button').nth(3).click();
  await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(15);
  await player.evaluate((v: HTMLVideoElement) => v.pause());
  await shot(page, 'video-ready');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', {name: 'Download MP4'}).click()]);
  expect(download.suggestedFilename()).toBe('what-happens-when-you-pay-by-upi-v1.mp4');
  const file = await download.path(), info = probe(file);
  expect(info.streams.map((s: {codec_name: string}) => s.codec_name).sort()).toEqual(['aac', 'h264']);
  // The download is byte for byte the video that was reviewed.
  const played = await context.request.get(await player.evaluate((v: HTMLVideoElement) => v.currentSrc.split('#')[0]));
  const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
  expect(sha(await played.body())).toBe(sha(readFileSync(file)));
  if (process.env.SHOTS) await download.saveAs(path.join(process.env.SHOTS, 'made.mp4'));

  // A picture change reuses the narration and every other scene, and the old video stays.
  await page.getByRole('button', {name: 'Use the scene on screen now'}).click();
  await expect(page.getByLabel('Where')).not.toHaveValue('');
  await page.getByLabel('What should change?').fill('Make the labels larger');
  await page.getByRole('button', {name: 'Make this change'}).click();
  await expect(page.getByRole('heading', {name: /Making the video of version 2|Waiting to start/})).toBeVisible();
  await expect(player).toBeVisible();
  await expect(page.getByRole('heading', {name: 'All videos'})).toBeVisible({timeout: 4 * 60_000});
  await expect(page.getByText('Showing now')).toBeVisible();
  await shot(page, 'video-revised');

  // The samples were recorded by the worker, and one really plays.
  await page.getByText('Change the narrator').click();
  await expect(page.getByRole('button', {name: 'This is the narrator now'})).toBeDisabled();
  await page.getByRole('button', {name: 'Listen to Indian English, male'}).click();
  await expect(page.getByRole('button', {name: 'Stop Indian English, male'})).toBeVisible();
  await expect.poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0.3);
  await page.getByRole('button', {name: 'Stop Indian English, male'}).click();
  await page.getByRole('radio', {name: 'Indian English, male'}).check();
  await shot(page, 'video-tools');
  await page.setViewportSize({width: 390, height: 844});
  await shot(page, 'phone-video');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({width: 1360, height: 900});

  await page.goto('/');
  await page.getByRole('button', {name: 'Ready', exact: true}).click();
  await expect(page.getByText('Video ready')).toBeVisible();
  const [again] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', {name: /^Download/}).click()]);
  expect(again.suggestedFilename()).toMatch(/-v2\.mp4$/);
  await page.waitForTimeout(800);
  await shot(page, 'dashboard-ready');

  // Another narrator says the same approved words in a new video.
  await page.goto(address);
  await page.getByText('Change the narrator').click();
  await page.getByRole('radio', {name: 'Indian English, male'}).check();
  await page.getByRole('button', {name: 'Make it with Indian English, male'}).click();
  await expect(page.getByRole('heading', {name: /Making the video of version 3|Waiting to start/})).toBeVisible();
  await expect(page.getByText(/Version 3\. Indian English, male/)).toBeVisible({timeout: 8 * 60_000});

  // A caption fix records nothing again and goes straight to a new video.
  await page.getByText('Fix a spelling or pronunciation').click();
  await page.getByLabel(/^Scene/).selectOption({index: 1});
  await page.getByLabel(/^Word/).selectOption('UPI');
  await page.getByLabel('Show it in captions as').fill('U.P.I.');
  await page.getByRole('button', {name: 'Fix this word'}).click();
  await expect(page.getByText(/Version 4\. Indian English, male/)).toBeVisible({timeout: 4 * 60_000});
  await shot(page, 'video-four');

  // Signed out, the same address gives nothing.
  const stranger = await browser.newContext();
  expect((await stranger.request.get(played.url())).status()).toBe(401);
  await stranger.close();
  await context.close();
});
