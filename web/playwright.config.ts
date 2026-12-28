import {defineConfig} from '@playwright/test';

// Uses its own database and ports. Run `npm run build` first.
export const env = {
  DB_PORT: '27117', DB_DIR: '.data/e2e', MONGODB_URI: 'mongodb://127.0.0.1:27117/e2e?replicaSet=rs0',
  BETTER_AUTH_URL: 'http://localhost:3100', BETTER_AUTH_SECRET: 'only-for-local-browser-tests-0000000000', GEMINI_API_KEY: '', ELEVENLABS_API_KEY: '', ELEVENLABS_VOICE_FEMALE: '', ELEVENLABS_VOICE_MALE: '',
  R2_ENDPOINT: '', R2_BUCKET: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', MEDIA_DIR: '.data/e2e-media',
  PRACTICE_PORT: '3199', INSTAGRAM_PRACTICE_URL: 'http://localhost:3199',
};
export default defineConfig({
  testDir: 'e2e', workers: 1, timeout: 60_000, reporter: 'list',
  use: {baseURL: env.BETTER_AUTH_URL, viewport: {width: 1360, height: 900}, trace: 'retain-on-failure'},
  webServer: [
    {command: 'npm run db', port: 27117, env, gracefulShutdown: {signal: 'SIGTERM', timeout: 10_000}},
    {command: 'npm run practice:instagram', port: 3199, env, gracefulShutdown: {signal: 'SIGTERM', timeout: 5_000}},
    {command: 'npm run start -- -p 3100', url: `${env.BETTER_AUTH_URL}/sign-in`, env},
  ],
});
