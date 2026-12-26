import {APIError} from 'better-auth/api';
import {betterAuth} from 'better-auth';
import {mongodbAdapter} from 'better-auth/adapters/mongodb';
import {ObjectId} from 'mongodb';
import {collections, mongo} from './db';

const create = () => {
  const {client, db} = mongo();
  return betterAuth({
    appName: 'NamasteVideo.ai',
    database: mongodbAdapter(db, {client}),
    emailAndPassword: {
      enabled: true,
      // Accounts are made by the operator (`npm run access`), never by a visitor.
      disableSignUp: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
    },
    disabledPaths: ['/request-password-reset', '/update-user', '/change-email', '/delete-user'],
    rateLimit: {enabled: process.env.NODE_ENV === 'production', storage: 'database'},
    telemetry: {enabled: false},
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const user = await db.collection('user').findOne({_id: new ObjectId(session.userId)});
            const approved = user && await collections().access.findOne({_id: String(user.email).toLowerCase()});
            if (!approved) throw new APIError('FORBIDDEN', {code: 'NOT_APPROVED', message: 'This account no longer has access.'});
          },
        },
      },
    },
  });
};

// Created on first use so that `next build` does not need a database.
let instance: ReturnType<typeof create> | undefined;
export const auth = () => (instance ??= create());
