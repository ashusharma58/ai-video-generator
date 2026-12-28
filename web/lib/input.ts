import {z} from 'zod';
import {LIMITS} from './records';

const n = (max: number) => max.toLocaleString('en-IN');
export const voice = z.enum(['indian-english-female', 'indian-english-male']);
export const rev = z.number().int().nonnegative();
export const pin = z.object({versionId: z.string().max(60), rev});
export const projectChange = z.object({
  rev,
  title: z.string().trim().min(1, 'A video needs a name.').max(LIMITS.title, `Keep the name under ${n(LIMITS.title)} characters.`).optional(),
  voice: voice.optional(),
  idea: z.object({
    topic: z.string().max(LIMITS.topic, `Keep the topic under ${n(LIMITS.topic)} characters.`),
    audience: z.string().max(LIMITS.audience, `Keep the audience under ${n(LIMITS.audience)} characters.`),
    notes: z.string().max(LIMITS.notes, `Keep notes under ${n(LIMITS.notes)} characters.`),
  }).partial().optional(),
});
export const narrationChange = pin.extend({
  narration: z.record(z.string().max(40), z.string()
    .min(LIMITS.narrationMin, 'Narration is too short.').max(LIMITS.narrationMax, `Keep each scene under ${n(LIMITS.narrationMax)} characters.`)
    .regex(/[\p{L}\p{N}]/u, 'Narration needs words.')),
});
export const revisionRequest = pin.extend({
  request: z.string().trim().min(1, 'Describe the change first.').max(LIMITS.request, `Keep requests under ${n(LIMITS.request)} characters.`),
  sceneId: z.string().max(40).nullable(),
  fromVideo: z.boolean().default(false),
});
const fix = z.string().trim().max(60, 'Keep it under 60 characters.');
export const wordFix = pin.extend({
  sceneId: z.string().max(40), word: z.string().min(1).max(60),
  caption: fix.regex(/^\S{0,30}$/u, 'A caption fix is one word of up to 30 characters, with no spaces.').optional(),
  say: fix.optional(),
  meaning: z.enum(['caption-only', 'spoken']).optional(),
}).refine((f) => f.caption !== undefined || f.say !== undefined, 'Enter a spelling or a pronunciation.');
export const narratorChange = z.object({versionId: z.string().max(60), voice});
export const ideaMessage = z.object({text: z.string().trim().min(1, 'Write a message first.').max(LIMITS.topic, `Keep messages under ${n(LIMITS.topic)} characters.`)});

export const postRequest = z.object({
  videoId: z.string().max(60), accountId: z.string().max(60),
  // Over-long captions are explained by the caption rules, so this only stops abuse.
  caption: z.string().max(10_000), coverScene: z.string().max(40),
  when: z.object({local: z.string().max(20), timezone: z.string().max(60), pick: z.enum(['first', 'second']).nullable()}).nullable(),
  again: z.boolean().default(false),
});
export const newPost = postRequest.extend({requestId: z.uuid()});
export const postAction = z.discriminatedUnion('action', [
  postRequest.extend({action: z.literal('change'), rev}),
  z.object({action: z.literal('cancel')}),
  z.object({action: z.literal('recheck')}),
  z.object({action: z.literal('settle'), posted: z.boolean()}),
]);
