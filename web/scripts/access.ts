/**
 * Operator command for the approved-email list (PRD FR-01). There is no public sign-up.
 *   npm run access -- add someone@example.com "Their Name"
 *   npm run access -- link someone@example.com     new password link, for recovery
 *   npm run access -- remove someone@example.com   blocks sign-in and ends sessions; stops waiting posts; keeps their projects
 *   npm run access -- list
 */
import {randomBytes} from 'node:crypto';
import {auth} from '../lib/auth';
import {collections, mongo} from '../lib/db';
import {stopPostsOf} from '../lib/posts';

const [command, rawEmail, name] = process.argv.slice(2);
const email = rawEmail?.trim().toLowerCase();
const HOURS = 48;

async function passwordLink(userId: string) {
  const token = randomBytes(24).toString('base64url');
  const {internalAdapter} = await auth().$context;
  await internalAdapter.createVerificationValue({identifier: `reset-password:${token}`, value: userId, expiresAt: new Date(Date.now() + HOURS * 3_600_000)});
  return `${process.env.BETTER_AUTH_URL ?? 'http://localhost:3000'}/set-password?token=${token}`;
}

async function change(email: string) {
  const {internalAdapter} = await auth().$context;
  const {access} = collections();
  const found = (await internalAdapter.findUserByEmail(email))?.user;
  if (command === 'add') {
    await access.updateOne({_id: email}, {$setOnInsert: {addedAt: new Date()}}, {upsert: true});
    const user = found ?? await internalAdapter.createUser({email, name: name ?? email.split('@')[0], emailVerified: true}, {method: 'admin'});
    console.log(`${email} can now sign in. Send them this link to choose a password. It works once, for ${HOURS} hours:\n${await passwordLink(user.id)}`);
  } else if (command === 'link') {
    if (!found || !(await access.findOne({_id: email}))) throw new Error(`${email} is not on the approved list. Use "add" first.`);
    console.log(`This link works once, for ${HOURS} hours:\n${await passwordLink(found.id)}`);
  } else if (command === 'remove') {
    const {deletedCount} = await access.deleteOne({_id: email});
    if (found) await internalAdapter.deleteUserSessions(found.id);
    const stopped = found ? await stopPostsOf(found.id) : 0;
    console.log(deletedCount ? `${email} can no longer sign in. Their projects were kept.${stopped ? ` Instagram posts stopped: ${stopped}.` : ''}` : `${email} was not on the approved list.`);
  } else {
    throw new Error(`Unknown command "${command}"`);
  }
}

try {
  const {access} = collections();
  if (command === 'list') {
    for (const row of await access.find().sort({_id: 1}).toArray()) console.log(row._id);
  } else if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error('Use: add <email> [name] | link <email> | remove <email> | list');
  } else await change(email);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  // Better Auth sets up its indexes in the background; closing under it logs false alarms.
  if (command !== 'list') await new Promise((done) => setTimeout(done, 1_000));
  await mongo().client.close();
}
