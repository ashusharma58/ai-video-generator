/** A local MongoDB for development. Data stays in web/.data between runs. */
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {MongoMemoryReplSet} from 'mongodb-memory-server';

const dbPath = path.resolve(import.meta.dirname, '..', process.env.DB_DIR ?? '.data/db');
await mkdir(dbPath, {recursive: true});
const server = await MongoMemoryReplSet.create({
  replSet: {name: 'rs0', count: 1, storageEngine: 'wiredTiger'},
  instanceOpts: [{port: Number(process.env.DB_PORT ?? 27017), dbPath, storageEngine: 'wiredTiger'}],
});
console.log(`MongoDB is ready at ${server.getUri('namastevideo')}\nPress Ctrl+C to stop it.`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await server.stop({doCleanup: false}); process.exit(0); });
