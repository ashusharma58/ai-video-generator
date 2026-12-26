import {z} from 'zod';

/**
 * The structured scene contract (PRD 8.3) for the eight motion patterns (PRD 2.2).
 * Model output is parsed through this file and is never executed.
 */
const id = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
const text = (max: number) => z.string().min(1).max(max).regex(/\S/u);

export const ICONS = [
  'phone', 'bank', 'shop', 'hub', 'chai', 'lock', 'rupee', 'check', 'card', 'sprout', 'cooler',
  'mango', 'sun', 'basket', 'question', 'dice', 'swap', 'cause', 'eye', 'clock', 'message', 'line', 'curve',
] as const;
const icon = z.enum(ICONS);
const tone = z.enum(['teal', 'marigold', 'plain']).default('plain');

const hook = z.object({
  component: z.literal('hook'),
  icons: z.array(z.object({id, icon, tone, label: text(18).optional()}).strict()).min(1).max(3),
}).strict();

const diagram = z.object({
  component: z.literal('diagram'),
  nodes: z.array(z.object({
    id, icon, tone, label: text(20), col: z.number().int().min(1).max(3), row: z.number().int().min(1).max(3),
  }).strict()).min(2).max(6),
  links: z.array(z.object({id, from: id, to: id, label: text(16).optional()}).strict()).max(6),
  note: z.object({id, text: text(40)}).strict().optional(),
  /** Shows an empty tile where each unrevealed node will appear. */
  placeholders: z.boolean().default(false),
}).strict();

const flow = z.object({
  component: z.literal('flow'),
  stages: z.array(z.object({id, icon, tone, label: text(20), detail: text(44).optional()}).strict()).min(3).max(4),
}).strict();

const steps = z.object({
  component: z.literal('steps'),
  items: z.array(z.object({id, icon, tone, label: text(34), detail: text(44).optional()}).strict()).min(2).max(3),
}).strict();

const side = z.object({heading: text(16), icon, caption: text(40).optional()}).strict();
const comparison = z.object({
  component: z.literal('comparison'),
  left: side,
  right: side,
  points: z.array(z.object({id, side: z.enum(['left', 'right']), text: text(40)}).strict()).max(6).default([]),
  /** Stacked blocks drawn to one shared scale, for comparing amounts. */
  blocks: z.array(z.object({
    id, side: z.enum(['left', 'right']), label: text(18), value: z.number().positive(), accent: z.boolean().default(false),
  }).strict()).max(6).default([]),
}).strict();

const timeline = z.object({
  component: z.literal('timeline'),
  points: z.array(z.object({id, label: text(12), value: z.number().nonnegative(), display: text(12)}).strict()).min(2).max(4),
  /** Names the part of each bar that rises above the first point. */
  growthLabel: text(30).optional(),
}).strict();

const chart = z.object({
  component: z.literal('chart'),
  axis: z.array(text(8)).min(2).max(6),
  series: z.array(z.object({
    id, label: text(18), tone, values: z.array(z.number().nonnegative()).min(2).max(6),
    /** Value labels by axis index, shown once the line reaches that point. */
    marks: z.array(z.object({index: z.number().int().nonnegative(), display: text(14)}).strict()).max(3).default([]),
  }).strict()).min(1).max(2),
  /** Required: charts must say where their numbers come from (FR-05). */
  basis: text(56),
}).strict();

const takeaway = z.object({
  component: z.literal('takeaway'),
  emphasis: text(40),
  support: z.object({id, text: text(70)}).strict().optional(),
  icons: z.array(z.object({id, icon, tone}).strict()).min(1).max(3),
}).strict();

export const visualSchema = z.discriminatedUnion('component', [hook, diagram, flow, steps, comparison, timeline, chart, takeaway]);

export const eventSchema = z.object({
  id,
  target: id,
  action: z.enum(['reveal', 'emphasize', 'send', 'block', 'advance']),
  /** The narration words this movement belongs to. */
  on: text(80),
  /** Which appearance of those words, when they are spoken more than once. */
  nth: z.number().int().min(1).max(9).default(1),
  /** Positive values start the movement before the words are spoken. */
  leadMs: z.number().int().min(0).max(600).default(0),
  durationMs: z.number().int().min(100).max(4000).default(500),
  /** `send` only: the pill that travels along the link. */
  token: z.object({text: text(14), kind: z.enum(['message', 'money'])}).strict().optional(),
  reverse: z.boolean().default(false),
  /** `advance` only: axis index the chart line is drawn to. */
  toIndex: z.number().int().min(1).max(5).optional(),
}).strict();

export const sceneSchema = z.object({
  id,
  purpose: text(160),
  title: text(64),
  narration: z.string().min(12).max(600),
  /** Single words the voice should say differently. The caption keeps the original. */
  say: z.record(z.string().regex(/^[\p{L}\p{N}]+$/u), text(60)).default({}),
  /** Single words the caption should spell differently. The voice is unaffected. */
  captionSpelling: z.record(z.string().regex(/^[\p{L}\p{N}]+$/u), z.string().regex(/^\S{1,30}$/u)).default({}),
  visual: visualSchema,
  events: z.array(eventSchema).max(12),
  /** True when the picture carries over from the previous scene without a cut. */
  continues: z.boolean().default(false),
  labelScale: z.number().min(1).max(1.4).default(1),
}).strict();

export const storyboardSchema = z.object({
  schemaVersion: z.literal(1),
  id,
  title: text(80),
  audience: text(120),
  learningObjective: text(240),
  kind: z.enum(['process', 'comparison', 'concept']),
  voice: z.enum(['indian-english-female', 'indian-english-male']),
  provenance: z.object({script: z.enum(['stand-in', 'gemini']), model: z.string().max(60).optional()}).strict(),
  scenes: z.array(sceneSchema).min(3).max(10),
}).strict();

export type Storyboard = z.infer<typeof storyboardSchema>;
export type Scene = z.infer<typeof sceneSchema>;
export type Visual = z.infer<typeof visualSchema>;
export type VisualOf<C extends Visual['component']> = Extract<Visual, {component: C}>;
export type IconName = (typeof ICONS)[number];
export type Tone = 'teal' | 'marigold' | 'plain';

/** Every animatable object in a visual, with the actions it supports. */
export function targetsOf(visual: Visual): Map<string, readonly string[]> {
  const basic: readonly string[] = ['reveal', 'emphasize'];
  const link: readonly string[] = ['reveal', 'send', 'block'];
  switch (visual.component) {
    case 'hook': return new Map(visual.icons.map((o) => [o.id, basic]));
    case 'takeaway': return new Map([...visual.icons, ...(visual.support ? [visual.support] : [])].map((o) => [o.id, basic]));
    case 'flow': return new Map(visual.stages.map((o) => [o.id, basic]));
    case 'steps': return new Map(visual.items.map((o) => [o.id, basic]));
    case 'timeline': return new Map(visual.points.map((o) => [o.id, basic]));
    case 'chart': return new Map(visual.series.map((o) => [o.id, ['advance']]));
    case 'comparison': return new Map([
      ['left', basic] as const, ['right', basic] as const,
      ...[...visual.points, ...visual.blocks].map((o) => [o.id, basic] as const),
    ]);
    case 'diagram': return new Map([
      ...visual.nodes.map((o) => [o.id, basic] as const),
      ...visual.links.map((o) => [o.id, link] as const),
      ...(visual.note ? [[visual.note.id, basic] as const] : []),
    ]);
  }
}

export function phraseOffset(source: string, phrase: string, nth: number): number {
  let at = -1;
  for (let i = 0; i < nth; i++) {
    at = source.indexOf(phrase, at + 1);
    if (at < 0) return -1;
  }
  return at;
}

/** Structural problems a schema cannot express. An empty list means valid. */
export function storyboardIssues(board: Storyboard): string[] {
  const issues: string[] = [];
  const duplicates = (ids: string[]) => ids.filter((v, i) => ids.indexOf(v) !== i);
  for (const d of duplicates(board.scenes.map((s) => s.id))) issues.push(`Scene id "${d}" is used twice`);
  if (board.scenes[0].continues) issues.push('The first scene cannot continue a previous one');
  for (const scene of board.scenes) {
    const at = `Scene "${scene.id}"`;
    const {visual} = scene;
    const targets = targetsOf(visual);
    for (const d of duplicates(scene.events.map((e) => e.id))) issues.push(`${at}: event id "${d}" is used twice`);
    if (visual.component === 'diagram') {
      const nodes = new Set(visual.nodes.map((n) => n.id));
      if (targets.size !== visual.nodes.length + visual.links.length + (visual.note ? 1 : 0)) issues.push(`${at}: object ids must be unique`);
      for (const link of visual.links) if (link.from === link.to || !nodes.has(link.from) || !nodes.has(link.to)) issues.push(`${at}: link "${link.id}" does not join two nodes`);
      const cells = visual.nodes.map((n) => `${n.col}/${n.row}`);
      if (new Set(cells).size !== cells.length) issues.push(`${at}: two nodes share one grid cell`);
    }
    if (visual.component === 'chart') {
      for (const s of visual.series) {
        if (s.values.length !== visual.axis.length) issues.push(`${at}: series "${s.id}" needs one value per axis label`);
        if (s.marks.some((m) => m.index >= visual.axis.length)) issues.push(`${at}: series "${s.id}" marks a point outside the axis`);
      }
    }
    if (visual.component === 'takeaway' && !scene.title.includes(visual.emphasis)) issues.push(`${at}: emphasis must be part of the title`);
    for (const event of scene.events) {
      if (!targets.get(event.target)?.includes(event.action)) issues.push(`${at}: "${event.action}" is not possible on "${event.target}"`);
      if (phraseOffset(scene.narration, event.on, event.nth) < 0) issues.push(`${at}: cue "${event.on}" is not in the narration`);
      if ((event.action === 'send') !== Boolean(event.token)) issues.push(`${at}: only "send" events carry a token, and they must`);
      if ((event.action === 'advance') !== (event.toIndex !== undefined)) issues.push(`${at}: only "advance" events carry toIndex, and they must`);
      if (visual.component === 'chart' && (event.toIndex ?? 0) >= visual.axis.length) issues.push(`${at}: toIndex is outside the axis`);
    }
    const words = new Set(scene.narration.match(/[\p{L}\p{N}]+/gu));
    for (const word of [...Object.keys(scene.say), ...Object.keys(scene.captionSpelling)]) {
      if (!words.has(word)) issues.push(`${at}: "${word}" is not a word in the narration`);
    }
  }
  return issues;
}

export function parseStoryboard(input: unknown): Storyboard {
  const board = storyboardSchema.parse(input);
  const issues = storyboardIssues(board);
  if (issues.length) throw new Error(`Invalid storyboard:\n- ${issues.join('\n- ')}`);
  return board;
}
