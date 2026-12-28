import assert from 'node:assert/strict';
import {randomBytes, randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import {createServer, type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test, {after, before, beforeEach} from 'node:test';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import {GET as media} from '../app/api/instagram/media/[pass]/route';
import {POST as deauthorize} from '../app/api/instagram/deauthorize/route';
import {POST as deleteData} from '../app/api/instagram/delete-data/route';
import {assetKey, saveAsset} from '../lib/assets';
import {captionProblem} from '../lib/caption';
import {collections, mongo, ready} from '../lib/db';
import {Problematic} from '../lib/http';
import {beginConnect, disconnect, finishConnect, instagramView, renewConnections} from '../lib/instagram/connection';
import {faultOf} from '../lib/instagram/graph';
import {mediaPass, readMediaPass, readSignedRequest, seal, unseal} from '../lib/instagram/secrets';
import {instagramSetup} from '../lib/instagram/settings';
import {instantsOf, validZone, wallClock} from '../lib/local-time';
import {approveVideo, cancelPost, changePost, createPost, dueTime, recheckPost, settleByHand, stopPostsOf, type Payload} from '../lib/posts';
import {createProject, deleteProject, listProjects, projectView} from '../lib/projects';
import {advance, claimPost} from '../lib/publish-queue';
import type {PostDoc, VideoDoc} from '../lib/records';
import {storage} from '../lib/storage';
import {markMissing} from '../lib/videos';
import {PEOPLE, startPracticeInstagram, type PracticeInstagram} from '../practice/instagram';

let server: MongoMemoryReplSet, folder: string, practice: PracticeInstagram, app: Server;
const [maker, school] = PEOPLE;
before(async () => {
  folder = process.env.MEDIA_DIR = await fs.mkdtemp(path.join(tmpdir(), 'media-'));
  server = await MongoMemoryReplSet.create({replSet: {count: 1, storageEngine: 'wiredTiger'}});
  process.env.MONGODB_URI = server.getUri('test');
  // Only the address that the practice Instagram downloads videos from.
  app = createServer(async (request, response) => {
    const answer = await media(new Request(`http://app${request.url}`), {params: Promise.resolve({pass: request.url!.split('/').at(-1)!})});
    response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise<void>((done) => app.listen(0, done));
  practice = await startPracticeInstagram();
  Object.assign(process.env, {BETTER_AUTH_SECRET: 'for-tests-only', BETTER_AUTH_URL: `http://localhost:${(app.address() as AddressInfo).port}`, INSTAGRAM_PRACTICE_URL: practice.url});
  await ready();
});
after(async () => { await practice.stop(); app.closeAllConnections(); app.close(); await mongo().client.close(); await server.stop(); await fs.rm(folder, {recursive: true}); });
beforeEach(async () => {
  for (const name of Object.keys(practice.faults)) delete practice.faults[name as keyof typeof practice.faults];
  practice.posts.length = 0;
  // One person per practice account, so each test starts with both free and nothing waiting.
  await Promise.all([collections().connections.deleteMany({}), collections().posts.deleteMany({})]);
});

const fails = (work: Promise<unknown>, code: string) => assert.rejects(work, (e) => e instanceof Problematic && e.code === code);
/** Follows the sign-in page's link for an account, as a person would. */
async function signIn(url: string, link: string): Promise<URLSearchParams> {
  const html = await (await fetch(url)).text();
  const choice = [...html.matchAll(/<a class="choice" href="([^"]+)">([^<]+)</g)].find((m) => m[2].startsWith(link))!;
  return new URL(choice[1].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))).searchParams;
}
async function connect(owner: string, link = `@${maker.username} (`) {
  const {url} = await beginConnect(owner, '/account');
  return (await finishConnect(owner, await signIn(url, link))).result;
}
async function finished(owner = `user-${randomUUID()}`, projectId?: string) {
  const id = projectId ?? (await createProject(owner)).id, videoId = randomUUID(), owned = {ownerId: owner, projectId: id}, local = path.join(folder, `${videoId}.mp4`);
  await fs.writeFile(local, randomBytes(2_000));
  await saveAsset(owned, `videos/${videoId}/video.mp4`, local, 'video/mp4');
  const video: VideoDoc = {
    _id: videoId, ...owned, versionId: 'v', versionNumber: 1, jobId: 'j', file: assetKey(owned, `videos/${videoId}/video.mp4`), timeline: '', sha256: '', bytes: 2_000, seconds: 70,
    voice: 'indian-english-female', voiceSource: 'stand-in', voiceKey: 'k', script: {script: 'stand-in'}, scenes: [{id: 'hook', title: 'Hook', start: 0}, {id: 'end', title: 'End', start: 40}], checks: {}, missing: false, createdAt: new Date(),
  };
  await collections().videos.insertOne(video);
  return {owner, id, videoId};
}
async function readyToPost() {
  const made = await finished();
  await approveVideo(made.owner, made.id, made.videoId);
  assert.equal(await connect(made.owner), 'connected');
  const ask = (more: Partial<Payload> = {}): Payload => ({videoId: made.videoId, accountId: maker.userId, caption: 'Four moves behind every UPI payment', coverScene: 'hook', when: null, again: false, ...more});
  const post = async () => (await collections().posts.find({projectId: made.id}).sort({createdAt: -1}).limit(1).toArray())[0];
  return {...made, ask, post, view: () => projectView(made.owner, made.id), create: (more?: Partial<Payload>) => createPost(made.owner, made.id, randomUUID(), ask(more))};
}
const hour = (n: number) => ({local: wallClock(new Date(Date.now() + n * 3_600_000), 'Asia/Kolkata'), timezone: 'Asia/Kolkata', pick: null});
const patch = (post: PostDoc, set: Partial<PostDoc>) => collections().posts.updateOne({_id: post._id}, {$set: set});
/** Does the sender's work without the waiting, until nothing more is due or `until` is reached. */
async function run(until: PostDoc['state'][] = ['published', 'attention', 'cancelled'], turns = 12) {
  await collections().posts.updateMany({live: true, state: {$ne: 'scheduled'}}, {$set: {notBefore: new Date(0)}});
  for (let i = 0; i < turns; i++) {
    const post = await claimPost('w1');
    if (!post) return;
    await advance(post);
    const now = (await collections().posts.findOne({_id: post._id}))!;
    if (until.includes(now.state)) return;
    await new Promise((done) => setTimeout(done, 25));
    await patch(now, {notBefore: new Date(0)});
  }
}
const count = (call: string) => practice.calls.filter((c) => c.endsWith(call)).length;

test('connecting: the account is stored encrypted, and only for the person who started', async () => {
  const {url} = await beginConnect('asha', '/projects/p1/publish'), query = await signIn(url, `@${maker.username} (`);
  assert.equal((await finishConnect('ravi', query)).result, 'expired');
  assert.equal((await finishConnect('asha', query)).result, 'expired', 'the attempt is used up, even by the wrong person');
  assert.equal((await finishConnect('asha', new URLSearchParams({code: 'x'}))).result, 'expired');

  const again = await beginConnect('asha', '/projects/p1/publish');
  assert.deepEqual(await finishConnect('asha', await signIn(again.url, `@${maker.username} (`)), {result: 'connected', returnTo: '/projects/p1/publish'});
  const stored = (await collections().connections.findOne({_id: 'asha'}))!;
  assert.doesNotMatch(JSON.stringify(stored), /practice\.maker\.[0-9a-f]/);
  assert.deepEqual(await instagramView('asha'), {unavailable: null, practice: true, account: {id: maker.userId, username: maker.username, type: maker.type, needsReconnect: false}});
  assert.equal((await instagramView('ravi')).account, null);
});

test('connecting: old attempts, cancelling, missing permission, personal and taken accounts', async () => {
  const {url} = await beginConnect('asha', '/account'), query = await signIn(url, `@${maker.username} (`);
  await collections().connectStates.updateMany({}, {$set: {expiresAt: new Date(0)}});
  assert.equal((await finishConnect('asha', query)).result, 'expired');
  assert.equal(await connect('asha', 'Cancel'), 'cancelled');
  assert.equal(await connect('asha', `@${maker.username}, without`), 'permission');
  assert.equal(await connect('asha', '@practice.personal'), 'personal');
  assert.equal((await instagramView('asha')).account, null);
  assert.equal(await connect('asha'), 'connected');
  assert.equal(await connect('ravi'), 'taken');
  assert.equal((await instagramView('ravi')).account, null);
  await disconnect('asha');
  assert.equal(await connect('ravi'), 'connected');
});

test('post now: one video goes out once, with its caption, cover and AI label', async () => {
  const {owner, id, ask, view, post, videoId} = await readyToPost(), requestId = randomUUID();
  await Promise.all([1, 2, 3].map(() => createPost(owner, id, requestId, ask())));
  await createPost(owner, id, requestId, ask());
  await fails(createPost(owner, id, randomUUID(), ask()), 'busy');
  assert.equal(await collections().posts.countDocuments({projectId: id}), 1);
  await run();
  const [sent] = practice.posts, seen = (await view()).publishing.posts[0];
  assert.equal(practice.posts.length, 1);
  assert.deepEqual([sent.caption, sent.ai, sent.coverMs, sent.bytes], [ask().caption, true, 39_400, 2_000]);
  assert.deepEqual([seen.state, seen.live, seen.permalink], ['published', false, `${practice.url}/reel/${sent.id}/`]);
  assert.equal((await post()).mediaId, sent.id);
  assert.deepEqual((await listProjects(owner, 'published')).cards.map((c) => c.post!.posting), ['published']);
  const noted = await collections().events.find({projectId: id, name: /^post/}).sort({at: 1}).toArray();
  assert.deepEqual(noted.map((e) => e.name), ['post.requested', 'post.published']);
  assert.doesNotMatch(JSON.stringify(noted), /Four moves/);
  await createPost(owner, id, requestId, ask());
  assert.equal(await collections().posts.countDocuments({projectId: id}), 1, 'a late repeat of the same click does nothing');
  await fails(createPost(owner, id, randomUUID(), ask()), 'already-posted');
  await createPost(owner, id, randomUUID(), ask({again: true}));
  assert.equal((await collections().videos.findOne({_id: videoId}))!.missing, false);
});

test('what cannot be posted is refused before anything is sent', async () => {
  const {owner, id, ask} = await readyToPost(), other = await finished(owner, id);
  await fails(createPost(owner, id, randomUUID(), ask({videoId: other.videoId})), 'not-approved');
  await fails(createPost(owner, id, randomUUID(), ask({accountId: school.userId})), 'other-account');
  await fails(createPost(owner, id, randomUUID(), ask({caption: 'x'.repeat(2_201)})), 'caption');
  await fails(createPost(owner, id, randomUUID(), ask({coverScene: 'nope'})), 'invalid');
  await fails(createPost(owner, id, randomUUID(), ask({when: hour(-1)})), 'time');
  await fails(createPost('ravi', id, randomUUID(), ask()), 'not-found');
  await fails(approveVideo('ravi', id, other.videoId), 'not-found');
  assert.match(captionProblem('#a '.repeat(31))!, /30 hashtags/);
  assert.match(captionProblem('@a '.repeat(21))!, /20 @/);
  assert.equal(captionProblem(''), null);
});

test('an answer that never arrives is looked up, never sent again', async () => {
  for (const [fault, posted] of [['lost-after', 1], ['lost-before', 0]] as const) {
    await collections().connections.deleteMany({});
    practice.posts.length = 0;
    const {owner, id, view, post, create, ask} = await readyToPost(), before = count('media_publish');
    practice.faults.publish = fault;
    await create();
    await run(['unknown']);
    assert.equal((await post()).state, 'unknown');
    await fails(cancelPost(owner, id, (await post())._id), 'started');
    await fails(deleteProject(owner, id), 'busy');
    if (posted) await run();
    else {
      await run(undefined, 3);
      assert.equal((await post()).state, 'unknown', 'one "not published" soon after is not believed');
      await patch(await post(), {submittedAt: new Date(Date.now() - 6 * 60_000)});
      await run();
    }
    assert.equal(count('media_publish') - before, 1);
    assert.equal(practice.posts.length, posted);
    const seen = (await view()).publishing.posts[0];
    assert.deepEqual([seen.state, seen.problem?.code], posted ? ['published', undefined] : ['attention', 'not-posted']);
    if (posted) assert.equal(seen.permalink, `${practice.url}/reel/${practice.posts[0].id}/`);
    else {
      const {uploadId} = await post();
      await changePost(owner, id, seen.id, seen.rev, ask());
      await run();
      assert.deepEqual([practice.posts.length, (await post()).state, (await post()).uploadId], [1, 'published', uploadId], 'the same upload is used, so it cannot go out twice');
    }
  }
});

test('even when Instagram wrongly says "not published", trying again cannot make a second post', async () => {
  const {owner, id, ask, post, create} = await readyToPost();
  Object.assign(practice.faults, {publish: 'lost-after', staleStatus: true});
  await create();
  await run(['unknown']);
  await patch(await post(), {submittedAt: new Date(Date.now() - 6 * 60_000), notBefore: new Date(0)});
  await run();
  assert.equal((await post()).problem!.code, 'not-posted');
  await changePost(owner, id, (await post())._id, (await post()).rev, ask());
  await run(['unknown']);
  assert.equal(practice.posts.length, 1);
  delete practice.faults.staleStatus;
  await run();
  assert.deepEqual([practice.posts.length, (await post()).state], [1, 'published']);
});

test('a sender that dies while publishing leaves a post that is looked up, not sent again', async () => {
  const {post, create} = await readyToPost();
  await create();
  await run(['preparing'], 1);
  await new Promise((done) => setTimeout(done, 50));
  await patch(await post(), {state: 'publishing', submittedAt: new Date(), workerId: 'dead', leaseUntil: new Date(0), notBefore: new Date(0)});
  const before = count('media_publish');
  await advance((await claimPost('w2'))!);
  assert.deepEqual([(await post()).state, count('media_publish') - before], ['unknown', 0]);
});

test('a sender that lost its claim changes nothing', async () => {
  const {post, create} = await readyToPost();
  await create();
  await run(['preparing'], 1);
  await patch(await post(), {notBefore: new Date(0)});
  await new Promise((done) => setTimeout(done, 50));
  const slow = (await claimPost('w1'))!;
  await patch(slow, {leaseUntil: new Date(0)});
  const next = (await claimPost('w2'))!;
  await advance(slow);
  assert.equal(practice.posts.length, 0);
  await advance(next);
  assert.deepEqual([practice.posts.length, (await post()).state], [1, 'published']);
});

test('an unknown outcome can be settled by the person who looked', async () => {
  const {owner, id, post, create} = await readyToPost();
  practice.faults.publish = 'lost-before';
  await create();
  await run(['unknown']);
  const {_id} = await post();
  await recheckPost(owner, id, _id);
  await fails(settleByHand('ravi', id, _id, true), 'not-found');
  await settleByHand(owner, id, _id, false);
  assert.equal((await post()).problem!.code, 'not-posted');
  await fails(settleByHand(owner, id, _id, true), 'conflict');
});

test('refusals: some are tried again, some stop, and none is reported as posted', async () => {
  const cases = [
    [{publish: {status: 400, code: 4}}, 'published'], [{publish: {status: 400, code: 9007, subcode: 2207027}}, 'published'],
    [{upload: {status: 500, code: 2}}, 'published'], [{processing: {subcode: 2207053}}, 'published'], [{status: {status: 400, code: 24, subcode: 2207006}}, 'published'],
    [{publish: {status: 400, code: 9, subcode: 2207042}}, 'daily-limit'], [{quota: 50}, 'daily-limit'], [{publish: {status: 400, code: 4, subcode: 2207051}}, 'restricted'],
    [{upload: {status: 400, code: 36004, subcode: 2207010}}, 'rejected'], [{processing: {subcode: 2207026}}, 'rejected'], [{upload: {status: 400, code: 190}}, 'reconnect'],
  ] as const;
  for (const [fault, expected] of cases) {
    await collections().connections.deleteMany({});
    practice.posts.length = 0;
    const {post, create, view} = await readyToPost();
    for (const name of ['quota'] as const) delete practice.faults[name];
    Object.assign(practice.faults, fault);
    await create();
    await run();
    const {state, problem} = await post(), label = JSON.stringify(fault);
    assert.equal(expected === 'published' ? state : problem?.code, expected, label);
    assert.equal(practice.posts.length, expected === 'published' ? 1 : 0, label);
    if (expected === 'reconnect') assert.equal((await view()).publishing.instagram.account!.needsReconnect, true);
  }
  assert.deepEqual([faultOf(10, null, 403), faultOf(80_002, null, 400), faultOf(-1, null, 400), faultOf(null, null, 502)], ['login', 'busy', 'server', 'server']);
});

test('a post without its caption is published, says so, and is not repeated', async () => {
  const {view, create} = await readyToPost();
  practice.faults.publish = 'caption-dropped';
  await create();
  await run();
  const [seen] = (await view()).publishing.posts;
  assert.deepEqual([seen.state, seen.captionMissing, practice.posts.length], ['published', true, 1]);
});

test('scheduling: goes out at its time with exactly what was approved', async () => {
  const {owner, id, ask, post, create, view} = await readyToPost();
  await create({when: hour(2)});
  assert.equal(await claimPost('w1'), null);
  const newer = await finished(owner, id);
  await approveVideo(owner, id, newer.videoId);
  const seen = (await view()).publishing;
  assert.deepEqual([seen.posts[0].state, seen.posts[0].videoId, seen.approvedVideoId, seen.timezone], ['scheduled', ask().videoId, newer.videoId, 'Asia/Kolkata']);
  assert.deepEqual((await listProjects(owner, 'scheduled')).cards.map((c) => [c.post!.posting, c.post!.timezone]), [['scheduled', 'Asia/Kolkata']]);

  await changePost(owner, id, seen.posts[0].id, 0, ask({videoId: newer.videoId, caption: 'Newer', when: hour(3)}));
  await fails(changePost(owner, id, seen.posts[0].id, 0, ask({when: hour(4)})), 'conflict');
  assert.deepEqual([(await post()).videoId, (await post()).caption], [newer.videoId, 'Newer']);
  await patch(await post(), {dueAt: new Date(), notBefore: new Date()});
  await run();
  assert.deepEqual(practice.posts.map((p) => p.caption), ['Newer']);
});

test('scheduling: cancelling wins until the moment of publishing', async () => {
  const {owner, id, ask, post, create} = await readyToPost();
  await create();
  await run(['preparing'], 1);
  await patch(await post(), {notBefore: new Date(0)});
  await new Promise((done) => setTimeout(done, 50));
  const claimed = (await claimPost('w1'))!;
  await fails(changePost(owner, id, claimed._id, 0, ask()), 'started');
  await cancelPost(owner, id, claimed._id);
  await advance(claimed);
  assert.deepEqual([practice.posts.length, (await post()).state], [0, 'cancelled']);
  await create({when: hour(1)});
  await deleteProject(owner, id);
  assert.equal(await collections().posts.countDocuments({projectId: id}), 0);
});

test('a post that is more than 15 minutes late waits for its owner', async () => {
  const {owner, id, ask, post, create} = await readyToPost();
  await create({when: hour(1)});
  await patch(await post(), {dueAt: new Date(Date.now() - 16 * 60_000), notBefore: new Date(0)});
  await run();
  assert.deepEqual([(await post()).problem!.code, practice.posts.length], ['late', 0]);
  assert.equal((await listProjects(owner, 'attention')).cards.length, 1);
  await changePost(owner, id, (await post())._id, (await post()).rev, ask());
  await run();
  assert.equal(practice.posts.length, 1);
});

test('disconnecting pauses, the same account resumes, and another account never takes over', async () => {
  const {owner, id, ask, post, create, view} = await readyToPost();
  await create({when: hour(1)});
  const status = async () => [(await view()).publishing.posts[0].problem?.code, (await listProjects(owner, 'all')).cards[0].post!.posting];
  await disconnect(owner);
  assert.deepEqual(await status(), ['disconnected', 'attention']);
  await connect(owner);
  assert.deepEqual(await status(), [undefined, 'scheduled']);
  await connect(owner, `@${school.username}`);
  assert.deepEqual(await status(), ['other-account', 'attention']);
  await patch(await post(), {dueAt: new Date(), notBefore: new Date(0)});
  await run();
  assert.deepEqual([(await post()).problem!.code, practice.posts.length], ['other-account', 0]);
  await changePost(owner, id, (await post())._id, (await post()).rev, ask({accountId: school.userId}));
  await run();
  assert.equal(practice.posts[0].userId, school.userId);
});

test('a missing file pauses the post, and losing access stops it', async () => {
  const {owner, id, videoId, post, create, view} = await readyToPost();
  await create({when: hour(1)});
  await storage().remove((await post()).file);
  await markMissing((await collections().videos.findOne({_id: videoId}))!);
  assert.equal((await view()).publishing.posts[0].problem!.code, 'missing');
  assert.equal((await listProjects(owner, 'attention')).cards.length, 1);
  await patch(await post(), {dueAt: new Date(), notBefore: new Date(0)});
  await run();
  assert.equal((await post()).problem!.code, 'missing');
  await cancelPost(owner, id, (await post())._id);
  await collections().connections.deleteMany({});
  const two = await readyToPost();
  await two.create({when: hour(1)});
  assert.equal(await stopPostsOf(two.owner), 1);
  assert.equal((await two.post()).state, 'attention');
});

test('connections are renewed before they run out, and marked when they cannot be', async () => {
  const {owner, create, view} = await readyToPost(), {connections} = collections();
  const first = (await connections.findOne({_id: owner}))!;
  await renewConnections();
  assert.equal((await connections.findOne({_id: owner}))!.token, first.token, 'not due yet');
  const due = () => connections.updateOne({_id: owner}, {$set: {renewAfter: new Date(0)}});
  await due(); await renewConnections();
  const renewed = (await connections.findOne({_id: owner}))!;
  assert.notEqual(renewed.token, first.token);
  practice.faults.renew = {status: 500, code: 2};
  await due(); await renewConnections();
  assert.equal((await connections.findOne({_id: owner}))!.state, 'connected');
  await create({when: hour(1)});
  practice.faults.renew = {status: 400, code: 190};
  await due(); await renewConnections();
  const seen = (await view()).publishing;
  assert.deepEqual([seen.instagram.account!.needsReconnect, seen.posts[0].problem!.code, (await connections.findOne({_id: owner}))!.token], [true, 'reconnect', null]);
});

test('Meta’s removal and deletion messages work only when Meta signed them', async () => {
  const {owner, create, view, post} = await readyToPost();
  await create({when: hour(1)});
  const send = (signed: string) => new Request('http://app', {method: 'POST', body: new URLSearchParams({signed_request: signed})});
  assert.equal((await deauthorize(send(practice.signedRequest(maker.scopedId, 'wrong')))).status, 400);
  assert.equal((await deleteData(send('nonsense'))).status, 400);
  assert.equal((await view()).publishing.posts[0].problem, null);
  assert.equal((await deauthorize(send(practice.signedRequest(maker.scopedId)))).status, 200);
  assert.equal((await view()).publishing.posts[0].problem!.code, 'reconnect');
  const answer = await (await deleteData(send(practice.signedRequest(maker.scopedId)))).json();
  assert.ok(answer.url.endsWith(`/instagram-deletion/${answer.confirmation_code}`));
  assert.ok(await collections().deletions.findOne({_id: answer.confirmation_code}));
  assert.deepEqual([(await instagramView(owner)).account, (await post()).state, (await post()).destination.username], [null, 'cancelled', '']);
});

test('secrets: tokens belong to one person, and video links to one post for a while', async () => {
  const key = randomBytes(32), sealed = seal('token', key, 'asha');
  assert.deepEqual([unseal(sealed, key, 'asha'), unseal(sealed, key, 'ravi'), unseal(sealed, randomBytes(32), 'asha'), unseal(`${sealed}x`, key, 'asha')], ['token', null, null, null]);
  assert.equal(readMediaPass(mediaPass('p1', 60)), 'p1');
  assert.equal(readMediaPass(mediaPass('p1', -1)), null);
  assert.equal(readMediaPass(mediaPass('p1', 60).replace('p1', 'p2')), null);
  assert.equal(readSignedRequest(practice.signedRequest('1'), 'practice-secret')!.userId, '1');
  const {post, create} = await readyToPost();
  await create({when: hour(1)});
  const get = async () => (await media(new Request('http://app'), {params: Promise.resolve({pass: mediaPass((await post())._id, 60)})})).status;
  assert.equal(await get(), 404, 'nothing is reachable before its time');
});

test('setup: half-finished or unsafe settings are explained instead of used', () => {
  const kept = {...process.env}, set = (more: Record<string, string>) => {
    for (const name of ['INSTAGRAM_PRACTICE_URL', 'INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET', 'INSTAGRAM_TOKEN_KEY']) delete process.env[name];
    Object.assign(process.env, more);
    const setup = instagramSetup();
    return setup.ready ? 'ready' : setup.why;
  };
  const real = {INSTAGRAM_APP_ID: '1', INSTAGRAM_APP_SECRET: 's', INSTAGRAM_TOKEN_KEY: randomBytes(32).toString('base64')};
  assert.match(set({}), /not set up/);
  assert.match(set({INSTAGRAM_APP_ID: '1'}), /Missing: INSTAGRAM_APP_SECRET, INSTAGRAM_TOKEN_KEY/);
  assert.match(set({...real, INSTAGRAM_TOKEN_KEY: 'short'}), /32 random bytes/);
  assert.match(set(real), /public https address/);
  assert.equal(set({...real, BETTER_AUTH_URL: 'https://app.example.com'}), 'ready');
  assert.match(set({INSTAGRAM_PRACTICE_URL: 'http://localhost:3999'}), /on this computer/);
  assert.match(set({INSTAGRAM_PRACTICE_URL: 'http://elsewhere.example', BETTER_AUTH_URL: 'http://localhost:3000'}), /on this computer/);
  Object.assign(process.env, kept);
});

test('times: skipped and repeated hours are noticed, and India needs no thought', () => {
  assert.deepEqual(instantsOf('2026-12-28T18:30', 'Asia/Kolkata').map((d) => d.toISOString()), ['2026-12-28T13:00:00.000Z']);
  assert.deepEqual(instantsOf('2027-03-14T02:30', 'America/New_York'), []);
  assert.deepEqual(instantsOf('2027-11-07T01:30', 'America/New_York').map((d) => d.toISOString()), ['2027-11-07T05:30:00.000Z', '2027-11-07T06:30:00.000Z']);
  assert.deepEqual([instantsOf('2027-02-30T10:00', 'UTC').length, instantsOf('soon', 'UTC').length, instantsOf('2027-01-01T00:15', 'Pacific/Kiritimati').length], [0, 0, 1]);
  assert.deepEqual([validZone('Asia/Calcutta'), validZone('Mars/Base'), validZone('')], ['Asia/Kolkata', null, null]);
  const now = Date.parse('2027-11-01T00:00Z'), at = (local: string, pick: 'first' | 'second' | null = null, timezone = 'America/New_York') => () => dueTime({local, timezone, pick}, now);
  assert.throws(at('2027-11-07T01:30'), /twice/);
  assert.equal(at('2027-11-07T01:30', 'second')().dueAt.toISOString(), '2027-11-07T06:30:00.000Z');
  assert.throws(at('2028-03-12T02:30'), /skip/);
  assert.throws(at('2027-11-01T00:04', null, 'UTC'), /5 minutes/);
  assert.equal(at('2027-11-01T00:05', null, 'UTC')().timezone, 'UTC');
  assert.throws(at('2029-01-01T00:00', null, 'UTC'), /next year/);
});
