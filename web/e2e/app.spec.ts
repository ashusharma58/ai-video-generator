import {execFileSync} from 'node:child_process';
import {expect, test, type Browser, type BrowserContext, type Page} from '@playwright/test';
import {env} from '../playwright.config';

const run = Date.now();
const people = {asha: `asha-${run}@example.com`, ravi: `ravi-${run}@example.com`};
const password = 'mango-cooler-summer';
const access = (...args: string[]) =>
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/access.ts', ...args], {env: {...process.env, ...env}, encoding: 'utf8'});
const shot = (page: Page, name: string) => process.env.SHOTS ? page.screenshot({path: `${process.env.SHOTS}/${name}.png`, fullPage: true}) : undefined;

let asha: BrowserContext, ravi: BrowserContext;
async function join(browser: Browser, who: keyof typeof people) {
  const link = access('add', people[who], who === 'asha' ? 'Asha' : 'Ravi').match(/http\S+/)![0];
  // Each run counts as its own visitor, so repeated runs do not meet the sign-in limit.
  const context = await browser.newContext({extraHTTPHeaders: {'x-forwarded-for': `10.${run % 250}.${Math.floor(run / 250) % 250}.${who === 'asha' ? 1 : 2}`}}), page = await context.newPage();
  await page.goto(link);
  await page.getByLabel('New password').fill(password);
  await page.getByLabel('Same password again').fill(password);
  await page.getByRole('button', {name: 'Save password'}).click();
  await expect(page.getByText('Your password is saved')).toBeVisible();
  await signIn(page, who);
  await expect(page.getByRole('heading', {name: 'Your videos'})).toBeVisible();
  // The link works once.
  const again = await context.request.post('/api/auth/reset-password', {data: {newPassword: 'something-else-1', token: new URL(link).searchParams.get('token')}, headers: {origin: env.BETTER_AUTH_URL}});
  expect(again.status()).toBe(400);
  await page.close();
  return context;
}
async function signIn(page: Page, who: keyof typeof people) {
  await page.getByLabel('Email').fill(people[who]);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', {name: 'Sign in'}).click();
}
async function createVideo(page: Page, topic: string) {
  await page.goto('/');
  await page.getByRole('button', {name: 'Create video'}).click();
  await page.getByRole('textbox', {name: 'Topic'}).fill(topic);
  await page.getByRole('button', {name: 'Create storyboard'}).click();
  await expect(page.getByRole('button', {name: 'Approve and make video'})).toBeVisible();
  return page.url().match(/projects\/([^/]+)/)![1];
}
const saved = (page: Page) => expect(page.getByText('Saved', {exact: true})).toBeVisible();

test.beforeAll(async ({browser}) => { asha = await join(browser, 'asha'); ravi = await join(browser, 'ravi'); });
test.afterAll(async () => { await asha?.close(); await ravi?.close(); });

test('there is no public sign-up, and signed-out requests are refused', async ({page, request}) => {
  const headers = {origin: env.BETTER_AUTH_URL};
  expect((await request.post('/api/auth/sign-up/email', {data: {email: 'x@example.com', password, name: 'X'}, headers})).status()).toBe(400);
  expect((await request.post('/api/auth/request-password-reset', {data: {email: people.asha}, headers})).status()).toBe(404);
  for (const path of ['/api/projects', '/api/voices', '/api/voices/indian-english-male/sample']) expect((await request.get(path)).status(), path).toBe(401);
  await page.goto('/projects/some-id/storyboard');
  await expect(page).toHaveURL(/sign-in\?next=/);
  await shot(page, 'sign-in');
});

test('an idea becomes an approved storyboard', async () => {
  const page = await asha.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await shot(page, 'empty');
  await page.getByRole('button', {name: 'What happens when you pay by UPI?'}).click();
  await expect(page.getByRole('textbox', {name: 'Topic'})).toHaveValue('What happens when you pay by UPI?');
  await page.getByLabel('Message').fill('I teach maths');
  await page.getByRole('button', {name: 'Suggest topics'}).click();
  await expect(page.getByText('not a reply to your message')).toBeVisible();
  await page.getByRole('radio', {name: 'Indian English, male'}).check();
  await saved(page);
  await shot(page, 'idea');
  await page.getByRole('button', {name: 'Create storyboard'}).click();
  await expect(page.getByText('Stand-in script.')).toBeVisible();
  await expect(page.getByText('Narrator: Indian English, male')).toBeVisible();
  await expect(page.locator('.scene .frame').first()).toContainText('What happens when you pay by UPI?');
  await page.evaluate(() => document.fonts.ready);
  await shot(page, 'storyboard');

  // Edit one scene, removing words that movements depend on.
  const recap = page.getByLabel('Narration for scene 6');
  await recap.fill('Every payment repeats four moves, and you now know all of them.');
  await expect(page.getByText('You changed words that a movement was tied to')).toBeVisible();
  await saved(page);
  await page.reload();
  await expect(recap).toHaveValue('Every payment repeats four moves, and you now know all of them.');

  // Text that cannot be saved says so and blocks approval.
  await recap.fill('Too');
  await expect(page.getByText('Not saved: this scene needs a few more words.')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Approve and make video'})).toBeDisabled();
  await recap.fill('Every payment is four moves. Request. Debit. Credit. Confirm.');
  await saved(page);

  await page.getByRole('listitem').filter({hasText: 'Scene 3'}).getByRole('button', {name: 'Ask for a change to this scene'}).click();
  await expect(page.getByLabel('Where')).toHaveValue('request');
  await page.getByLabel('What should change?').fill('Make the labels larger');
  await page.getByRole('button', {name: 'Make this change'}).click();
  await expect(page.getByText('Version 2. Changed: scene 3 label size.')).toBeVisible();
  await page.getByLabel('What should change?').fill('Explain this for a 12-year-old');
  await page.getByRole('button', {name: 'Make this change'}).click();
  await expect(page.getByText('only a few requests work')).toBeVisible();

  const chat = page.getByRole('region', {name: 'Ask for a change'});
  await expect(chat.getByRole('listitem')).toHaveCount(2);
  await expect(chat.getByText('This is version 2.')).toBeVisible();

  // One word can be fixed directly, and a caption that would say something else asks first.
  const second = page.getByRole('listitem').filter({hasText: 'Scene 2'}).last();
  await second.getByText('Fix a spelling or pronunciation').click();
  await second.getByLabel(/^Word/).selectOption('UPI');
  await second.getByLabel('Show it in captions as').fill('cards');
  await second.getByRole('button', {name: 'Fix this word'}).click();
  await expect(second.getByText('would show a different word')).toBeVisible();
  await shot(page, 'word-choice');
  await second.getByLabel('Show it in captions as').fill('U.P.I.');
  await second.getByRole('button', {name: 'Fix this word'}).click();
  await expect(second.getByText('is shown as “U.P.I.”')).toBeVisible();
  await shot(page, 'storyboard-chat');
  await second.getByRole('button', {name: 'Undo the fix for UPI'}).click();
  await expect(second.getByText('is shown as “U.P.I.”')).toHaveCount(0);

  await page.getByRole('button', {name: 'Play scene 2'}).click();
  await expect(page.getByRole('button', {name: 'Stop scene 2'})).toBeVisible();
  await page.getByRole('button', {name: 'Go back to version 1'}).click();
  await expect(page.getByText('Version 3. Copied from version 1.')).toBeVisible();

  // An edit made a moment before approving is part of what is approved.
  await recap.fill('So every payment has four moves. Request. Debit. Credit. Confirm.');
  await page.getByRole('button', {name: 'Approve and make video'}).click();
  await expect(page.getByRole('heading', {name: 'Waiting to start'})).toBeVisible();
  await expect(page.getByText('nothing is running to make it')).toBeVisible();
  await page.getByRole('button', {name: 'Cancel'}).click();
  await expect(page.getByRole('heading', {name: 'Cancelled'})).toBeVisible();
  await page.getByRole('link', {name: 'Go to the storyboard'}).click();
  await expect(recap).toHaveValue('So every payment has four moves. Request. Debit. Credit. Confirm.');
  await expect(recap).toHaveAttribute('readonly', '');
  await page.getByRole('button', {name: 'Edit as a new version'}).click();
  await expect(page.getByRole('button', {name: 'Approve and make video'})).toBeVisible();
  // The only refusal is the caption that would have shown a different word.
  expect(errors).toEqual([expect.stringContaining('422')]);
  await page.close();
});

test('a wide subject is narrowed, and any other topic gets a clear placeholder', async () => {
  const page = await asha.newPage();
  await page.goto('/');
  await page.getByRole('button', {name: 'Create video'}).click();
  await page.getByRole('textbox', {name: 'Topic'}).fill('Science');
  await page.getByRole('button', {name: 'Create storyboard'}).click();
  await expect(page.getByText('too wide for one')).toBeVisible();
  await shot(page, 'too-wide');
  await page.getByRole('button', {name: /Use this topic: Simple or compound/}).click();
  await expect(page.getByRole('textbox', {name: 'Topic'})).toHaveValue(/Simple or compound interest/);
  await createVideo(page, 'Explain photosynthesis to beginners');
  await expect(page.getByText('placeholder text, not a lesson')).toBeVisible();
  await shot(page, 'placeholder');
  await page.close();
});

test('two tabs cannot overwrite each other silently', async () => {
  const one = await asha.newPage();
  const id = await createVideo(one, 'Why do we have seasons?');
  await one.goto(`/projects/${id}/idea`);
  const two = await asha.newPage();
  await two.goto(`/projects/${id}/idea`);
  await two.getByLabel('Who is it for?').fill('Class 6');
  await saved(two);
  // Typed without focus returning to the first tab, so it has not refreshed.
  await one.getByRole('textbox', {name: 'Topic'}).fill('Why do we have seasons in India?');
  await expect(one.getByText('changed somewhere else')).toBeVisible();
  await one.getByRole('button', {name: 'Keep my typing'}).click();
  await saved(one);
  await expect(one.getByRole('textbox', {name: 'Topic'})).toHaveValue('Why do we have seasons in India?');
  await expect(one.getByLabel('Who is it for?')).toHaveValue('Class 6');
  await one.close(); await two.close();
});

test('typing survives going offline and an ended session', async ({browser}) => {
  const page = await ravi.newPage();
  const id = await createVideo(page, 'How do vaccines work?');
  const first = page.getByLabel('Narration for scene 1');
  await ravi.setOffline(true);
  await expect(page.locator('.scene .frame').first()).toContainText('How do vaccines work?');
  await first.fill('Typed while there was no connection at all.');
  await expect(page.getByText('Offline. Kept on this device')).toBeVisible();
  await ravi.setOffline(false);
  await saved(page);
  // Editing the opening must not turn a placeholder into a “prepared sample”.
  await expect(page.getByText('placeholder text, not a lesson')).toBeVisible();

  access('remove', people.ravi);
  await first.fill('Typed after the session had already ended.');
  await expect(page.getByText('Your session has ended')).toBeVisible();
  await shot(page, 'signed-out');
  await page.getByRole('link', {name: 'Sign in'}).click();
  await signIn(page, 'ravi');
  await expect(page.getByText('no longer has access')).toBeVisible();
  access('add', people.ravi);
  await page.waitForTimeout(10_000); // the sign-in limit for repeated attempts
  await signIn(page, 'ravi');
  await expect(page).toHaveURL(new RegExp(`${id}/storyboard`));
  await expect(first).toHaveValue('Typed after the session had already ended.');
  await saved(page);
  await page.close();
});

test('one person’s work is closed to another', async () => {
  const mine = await asha.newPage(), theirs = await ravi.newPage();
  const id = await createVideo(mine, 'Private topic about tides');
  const response = await theirs.goto(`/projects/${id}/storyboard`);
  expect(response!.status()).toBe(404);
  expect(await theirs.content()).not.toContain('tides');
  const headers = {'content-type': 'application/json'};
  for (const [method, path, data] of [
    ['get', '', undefined], ['patch', '', {rev: 1, title: 'Taken'}], ['delete', '', undefined], ['get', '/ideas', undefined], ['post', '/ideas', {text: 'hi'}],
    ['post', '/storyboard', undefined], ['post', '/storyboard/copy', {versionId: 'x'}], ['post', '/storyboard/approve', {versionId: 'x', rev: 0}],
    ['post', '/video', {versionId: 'x'}], ['post', '/video/cancel', {jobId: 'x'}], ['get', '/videos/x/file', undefined],
    ['post', '/storyboard/words', {versionId: 'x', rev: 0, sceneId: 'hook', word: 'a', say: 'b'}], ['post', '/video/voice', {versionId: 'x', voice: 'indian-english-male'}], ['post', '/events', {name: 'topic.selected'}],
  ] as const) {
    const result = await ravi.request[method](`/api/projects/${id}${path}`, {data, headers});
    expect(result.status(), `${method} ${path}`).toBe(404);
  }
  // A page on another site cannot use someone's session.
  const foreign = await asha.request.delete(`/api/projects/${id}`, {headers: {...headers, 'sec-fetch-site': 'cross-site'}});
  expect(foreign.status()).toBe(403);
  await theirs.goto('/');
  await expect(theirs.getByRole('heading', {name: 'Your videos'})).toBeVisible();
  await expect(theirs.getByText('tides')).toHaveCount(0);
  await mine.close(); await theirs.close();
});

test('videos can be filtered, renamed and deleted, on a phone too', async () => {
  const page = await asha.newPage();
  await createVideo(page, 'What happens when you pay by UPI?');
  await createVideo(page, 'Tides, for beginners');
  await page.goto('/');
  await expect(page.locator('.card').first()).toBeVisible();
  await page.waitForTimeout(800);
  await shot(page, 'dashboard');
  await page.getByRole('button', {name: 'Rename Tides, for beginners'}).click();
  await page.getByRole('textbox', {name: 'Name'}).fill('Tides for sailors');
  await page.getByRole('button', {name: 'Rename', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Tides for sailors'})).toBeVisible();
  await page.getByRole('button', {name: 'Ready', exact: true}).click();
  await expect(page.getByText('No finished videos yet')).toBeVisible();
  await page.getByRole('button', {name: 'All'}).click();
  await page.getByRole('button', {name: 'Delete Tides for sailors'}).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', {name: 'Tides for sailors', exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Delete Tides for sailors'}).click();
  await page.getByRole('button', {name: 'Delete video'}).click();
  await expect(page.getByRole('heading', {name: 'Tides for sailors', exact: true})).toHaveCount(0);

  await page.setViewportSize({width: 390, height: 844});
  await shot(page, 'phone-dashboard');
  await page.getByRole('link', {name: /pay by UPI/}).first().click();
  await expect(page.getByLabel('Narration for scene 1')).toBeVisible();
  await page.waitForTimeout(800);
  await shot(page, 'phone-storyboard');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/account');
  await shot(page, 'phone-account');
  await page.getByRole('button', {name: 'Sign out'}).click();
  await expect(page.getByRole('heading', {name: 'Sign in'})).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', {name: 'Sign in'})).toBeVisible();
});
