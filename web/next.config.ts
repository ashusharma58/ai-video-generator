import path from 'node:path';
import type {NextConfig} from 'next';

const config: NextConfig = {
  // The app shares its scene contract and drawing code with ../phase0-video-pipeline.
  turbopack: {root: path.join(import.meta.dirname, '..')},
  outputFileTracingRoot: path.join(import.meta.dirname, '..'),
  poweredByHeader: false,
  agentRules: false,
  headers: async () => [{
    source: '/:path*',
    headers: [
      {key: 'X-Frame-Options', value: 'DENY'},
      {key: 'X-Content-Type-Options', value: 'nosniff'},
      // Password links carry a token, so no page may leak its address.
      {key: 'Referrer-Policy', value: 'no-referrer'},
    ],
  }],
};
export default config;
