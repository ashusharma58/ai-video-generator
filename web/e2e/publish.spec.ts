import {execFileSync, spawn, type ChildProcess} from 'node:child_process';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {expect, test, type Page} from '@playwright/test';
import {env} from '../playwright.config';

// The whole Publish step against the practice Instagram, with the sender running as it does in real use.
test.describe.configure({mode: 'serial', timeout: 4 * 60_000});
test.use({actionTimeout: 15_000});
const run = Date.now(), password = 'mango-cooler-summer', practice = env.INSTAGRAM_PRACTICE_URL;
const node = (...args: string[]) => execFileSync(process.execPath, ['--import', 'tsx', ...args], {env: {...process.env, ...env}, encoding: 'utf8'});
const shot = (page: Page, name: string) => process.env.SHOTS ? page.screenshot({path: `${process.env.SHOTS}/${name}.png`, fullPage: true}) : undefined;
let sender: ChildProcess | undefined;
test.afterAll(() => { sender?.kill('SIGTERM'); });

const given = process.env.VIDEO, seconds = given ? '77.13' : '70';
function clip() {
  const file = given ?? path.resolve('.data/e2e-clip.mp4');
  if (!existsSync(file)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=270x480:r=5:d=${seconds}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file]);
  return file;
}
const choose = (page: Page, name: string | RegExp) => page.getByRole('link', {name}).first().click();

test('a finished video is approved, posted, scheduled, paused and cancelled', async ({browser}) => {
  const email = `isha-${run}@example.com`, link = node('scripts/access.ts', 'add', email, 'Isha').match(/http\S+/)![0];
  const context = await browser.newContext({viewport: {width: 1360, height: 900}, timezoneId: 'Asia/Calcutta', deviceScaleFactor: process.env.SHOTS ? 2 : 1, extraHTTPHeaders: {'x-forwarded-for': `10.8.${run % 250}.1`}});
  const page = await context.newPage(), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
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
  await expect(page.getByRole('heading', {name: 'Waiting to start'})).toBeVisible();
  const id = page.url().match(/projects\/([^/]+)/)![1];
  node('e2e/finish-video.ts', id, clip(), seconds);

  // Nothing can be posted before the video itself is approved.
  await page.goto(`/projects/${id}/publish`);
  await expect(page.getByRole('heading', {name: 'Approve a video first'})).toBeVisible();
  await page.getByRole('link', {name: 'Go to the video'}).click();
  await page.getByRole('button', {name: 'Approve and continue to publish'}).click();
  await expect(page.getByRole('heading', {name: 'Post to Instagram'})).toBeVisible();
  await expect(page.getByLabel('Caption')).toHaveValue(/What happens when you pay by UPI\?/);
  await expect(page.getByRole('button', {name: 'Post now'})).toBeDisabled();
  await page.waitForTimeout(500);
  await shot(page, 'publish-connect');

  // Cancelling at Instagram comes back to the same page, and what was typed is still there.
  await page.getByLabel('Caption').fill('Four moves behind every UPI payment. #UPI #learning');
  await page.getByRole('button', {name: 'Connect Instagram'}).click();
  await expect(page.getByText('Nothing here reaches Instagram')).toBeVisible();
  await choose(page, 'Cancel');
  await expect(page.getByText('Instagram was not connected. Nothing has changed.')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/projects/${id}/publish$`));
  await expect(page.getByLabel('Caption')).toHaveValue('Four moves behind every UPI payment. #UPI #learning');
  await page.getByRole('button', {name: 'Connect Instagram'}).click();
  await choose(page, /personal account/);
  await expect(page.getByText('That is a personal account')).toBeVisible();
  await page.getByRole('button', {name: 'Connect Instagram'}).click();
  await choose(page, '@practice.maker (professional account)');
  await expect(page.getByText('Instagram is connected.')).toBeVisible();
  await expect(page.getByText('Posting to @practice.maker')).toBeVisible();
  await page.getByLabel('Cover picture').selectOption({index: 2});
  await page.waitForTimeout(500);
  await shot(page, 'publish-ready');

  // With no sender running, the post waits and says why.
  await page.getByRole('button', {name: 'Post now to @practice.maker'}).dblclick();
  await expect(page.getByRole('heading', {name: 'Sending the video to Instagram'})).toBeVisible();
  await expect(page.getByText('Nothing is running that can send posts')).toBeVisible();
  sender = spawn(process.execPath, ['--import', 'tsx', 'worker/publish-only.ts'], {env: {...process.env, ...env}, stdio: 'inherit'});
  await expect(page.getByRole('heading', {name: 'Posted to @practice.maker'})).toBeVisible({timeout: 90_000});
  await shot(page, 'publish-posted');
  const [post] = await Promise.all([context.waitForEvent('page'), page.getByRole('link', {name: 'See the post'}).click()]);
  await expect(post.getByText('Four moves behind every UPI payment. #UPI #learning')).toBeVisible();
  await expect(post.getByText('AI info label')).toBeVisible();
  await post.close();
  const all = await (await context.request.get(practice)).text();
  expect(all.split('Four moves behind every UPI payment').length - 1).toBe(1);

  // The same video again needs a clear yes. This time it is scheduled.
  await page.getByRole('button', {name: 'Post this video again'}).click();
  await page.getByLabel('At a time I choose').check();
  await expect(page.getByLabel('Timezone')).toHaveValue('Asia/Kolkata');
  await expect(page.getByRole('button', {name: 'Schedule'})).toBeDisabled();
  await page.getByLabel(/Post it a second time/).check();
  await page.getByLabel('Timezone').selectOption('America/New_York');
  const year = new Date().getUTCFullYear() + (new Date().getUTCMonth() >= 2 ? 1 : 0), march = new Date(Date.UTC(year, 2, 1)), sunday = 1 + ((7 - march.getUTCDay()) % 7) + 7;
  await page.getByLabel('Date and time').fill(`${year}-03-${String(sunday).padStart(2, '0')}T02:30`);
  await expect(page.getByText('Clocks skip that time')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Schedule'})).toBeDisabled();
  await page.getByLabel('Timezone').selectOption('Asia/Kolkata');
  await expect(page.getByText(/Goes out on .*2:30 am \(Asia\/Kolkata\)/)).toBeVisible();
  await shot(page, 'publish-schedule');
  await page.getByRole('button', {name: 'Schedule'}).click();
  await expect(page.getByRole('heading', {name: 'Scheduled'})).toBeVisible();
  await shot(page, 'publish-scheduled');

  await page.getByRole('button', {name: 'Change caption, cover or time'}).click();
  await page.getByLabel('Caption').fill('A new caption');
  await page.getByRole('button', {name: 'Save the new schedule'}).click();
  await expect(page.getByRole('heading', {name: 'Scheduled'})).toBeVisible();

  await page.goto('/');
  await page.getByRole('button', {name: 'Scheduled', exact: true}).click();
  await expect(page.getByText(/Scheduled for .*\(Asia\/Kolkata\)/)).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, 'dashboard-scheduled');

  // Disconnecting warns and pauses. A different account never takes the post over by itself.
  await page.goto('/account');
  await shot(page, 'account-instagram');
  await page.getByRole('button', {name: 'Disconnect'}).click();
  await expect(page.getByText('One post is waiting to go out')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', {name: 'Disconnect'}).click();
  await expect(page.getByText('Not connected.')).toBeVisible();
  await page.getByRole('button', {name: 'Connect Instagram'}).click();
  await choose(page, '@practice.school (professional account)');
  await expect(page.getByText('Posts go to @practice.school')).toBeVisible();
  await page.goto(`/projects/${id}`);
  await expect(page.getByRole('heading', {name: 'This post is paused'})).toBeVisible();
  await expect(page.getByText('This post was approved for @practice.maker')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Post to @practice.school instead'})).toBeVisible();
  await page.setViewportSize({width: 390, height: 844});
  await shot(page, 'phone-publish-paused');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({width: 1360, height: 900});
  await page.getByRole('button', {name: 'Cancel this post'}).click();
  await expect(page.getByRole('heading', {name: 'Posted to @practice.maker'})).toBeVisible();
  expect(errors).toEqual([]);

  // Another person sees none of it, and the callback does nothing without a session.
  const stranger = await browser.newContext();
  expect((await stranger.request.get(`/api/projects/${id}`)).status()).toBe(401);
  expect((await stranger.request.get('/api/instagram/callback?state=x&code=y', {maxRedirects: 0})).headers().location).toContain('instagram=expired');
  expect((await stranger.request.post('/api/instagram/deauthorize', {form: {signed_request: 'a.b'}})).status()).toBe(400);
  await stranger.close();
  await context.close();
});
