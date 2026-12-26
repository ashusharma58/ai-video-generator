import {parseStoryboard, type Scene, type Storyboard} from '@video/contract';
import correlation from '../../../phase0-video-pipeline/storyboards/correlation.json';
import interest from '../../../phase0-video-pipeline/storyboards/interest.json';
import upi from '../../../phase0-video-pipeline/storyboards/upi.json';
import {LIMITS, type IdeaSuggestion} from '../records';
import {rewriteNarration} from '../story/narration';
import {sceneNamedIn} from './checks';
import type {PlanJob, Writer} from './types';

/**
 * Used until a Gemini key is configured. It never pretends to understand: known
 * sample topics return the Phase 0 sample storyboards, and anything else returns
 * a storyboard whose own words say that it is a placeholder.
 */
const SAMPLES = [
  {board: upi, match: /\bupi\b/i, idea: {topic: 'What happens when you pay by UPI?', angle: 'Follow one ₹30 payment for tea from the scan to the shop’s account.', takeaway: 'Banks move the money. UPI carries the message.'}},
  {board: interest, match: /\b(compound|simple) interest\b/i, idea: {topic: 'Simple or compound interest?', angle: 'Put the same ₹10,000 into two plans and watch them separate.', takeaway: 'Compounding needs time more than anything else.'}},
  {board: correlation, match: /\b(correlation|causation|coolers?)\b/i, idea: {topic: 'Do air coolers sell mangoes?', angle: 'Two sales lines rise together. Find the hidden reason.', takeaway: 'Moving together is a clue, not a proof.'}},
] satisfies {board: unknown; match: RegExp; idea: IdeaSuggestion}[];
const sampleIdeas = SAMPLES.map((s) => s.idea);

const BROAD = /^(?:the\s+)?(science|maths?|mathematics|history|physics|chemistry|biology|geography|economics|finance|money|technology|computers?|astronomy|space|health|art|music|politics|business|nature|engineering|ai)$/i;

function shorten(text: string, max: number): string {
  const line = text.trim().split(/\n/)[0].replace(/\s+/g, ' ');
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1), space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > max / 2 ? space : undefined).replace(/[\s,;:.]+$/, '')}…`;
}

function placeholder({boardId, idea, voice}: PlanJob): Storyboard {
  const topic = shorten(idea.topic, 60);
  return parseStoryboard({
    schemaVersion: 1, id: boardId, voice, kind: 'concept', provenance: {script: 'stand-in'},
    title: topic, audience: shorten(idea.audience, 110) || 'Curious beginners',
    learningObjective: `Placeholder. The real storyboard will state what viewers learn about: ${topic}`,
    scenes: [
      {id: 'hook', purpose: 'Open with a question about the topic', title: topic,
        narration: 'This is a placeholder script. It lets you try the storyboard before the real writer is connected. The first scene will open with a question your viewers care about.',
        visual: {component: 'hook', icons: [{id: 'question', icon: 'question', tone: 'marigold'}]},
        events: [{id: 'e1', target: 'question', action: 'emphasize', on: 'a question', durationMs: 1500}]},
      {id: 'parts', purpose: 'Introduce the parts of the idea', title: 'Introduce the parts',
        narration: 'Next, the script will introduce the parts of the idea, one at a time. Each part appears on screen as the narrator says its name.',
        visual: {component: 'diagram', nodes: [
          {id: 'first', icon: 'sun', tone: 'marigold', label: 'First part', col: 1, row: 1},
          {id: 'second', icon: 'sprout', tone: 'teal', label: 'Second part', col: 3, row: 2},
        ], links: [{id: 'link', from: 'first', to: 'second'}]},
        events: [{id: 'e1', target: 'first', action: 'reveal', on: 'the parts'}, {id: 'e2', target: 'second', action: 'reveal', on: 'one at a time'}, {id: 'e3', target: 'link', action: 'reveal', on: 'Each part appears', durationMs: 900}]},
      {id: 'process', purpose: 'Show how it works in order', title: 'Show how it works',
        narration: 'Then it will explain how things work, in order. First, what starts it. Next, what changes. Finally, what comes out at the end.',
        visual: {component: 'flow', stages: [
          {id: 's1', icon: 'line', tone: 'plain', label: 'What starts it'}, {id: 's2', icon: 'swap', tone: 'teal', label: 'What changes'}, {id: 's3', icon: 'check', tone: 'marigold', label: 'What comes out'},
        ]},
        events: [{id: 'e1', target: 's1', action: 'reveal', on: 'First'}, {id: 'e2', target: 's2', action: 'reveal', on: 'Next'}, {id: 'e3', target: 's3', action: 'reveal', on: 'Finally'}]},
      {id: 'compare', purpose: 'Clear up a common mix-up', title: 'Clear up a mix-up',
        narration: 'Most topics have a common mix-up. This scene will put what people often think beside what really happens, so the difference is easy to see.',
        visual: {component: 'comparison', left: {heading: 'Often thought', icon: 'question'}, right: {heading: 'Really happens', icon: 'eye'}},
        events: [{id: 'e1', target: 'left', action: 'reveal', on: 'what people often think'}, {id: 'e2', target: 'right', action: 'reveal', on: 'what really happens'}]},
      {id: 'example', purpose: 'Give two familiar examples', title: 'Bring it home',
        narration: 'After that come two examples from daily life. One from the kitchen or the market. And one that your viewers can try for themselves today.',
        visual: {component: 'steps', items: [{id: 'i1', icon: 'basket', tone: 'marigold', label: 'A familiar example'}, {id: 'i2', icon: 'eye', tone: 'teal', label: 'Something to try'}]},
        events: [{id: 'e1', target: 'i1', action: 'reveal', on: 'One from the kitchen'}, {id: 'e2', target: 'i2', action: 'reveal', on: 'And one'}]},
      {id: 'takeaway', purpose: 'Leave one idea behind', title: 'One idea to remember.',
        narration: 'The last scene will leave viewers with one idea to remember. For now, change any of these words, ask for larger labels, and try approving the storyboard.',
        visual: {component: 'takeaway', emphasis: 'One idea', icons: [{id: 'i1', icon: 'check', tone: 'teal'}]},
        events: [{id: 'e1', target: 'i1', action: 'reveal', on: 'one idea'}]},
    ],
  });
}

const CAN_DO = 'The real writer is not connected yet, so only a few requests work: “Make the labels larger”, “Pronounce SQL as sequel”, “Spell Anjali as Anjalee in captions” and “Replace "old words" with "new words"”. You can also edit any narration directly.';
const say = (message: string) => ({problem: {code: 'question' as const, message}});

function edit(request: string): ((scene: Scene) => Scene) | null {
  const quoted = '["“‘\']?', word = `${quoted}([\\p{L}\\p{N}]+)${quoted}`;
  if (/\b(labels?|text|words)\b.*\b(larger|bigger)\b|\b(larger|bigger)\b.*\b(labels?|text)\b/i.test(request)) {
    return (s) => ({...s, labelScale: Math.min(1.4, Math.round((s.labelScale + 0.15) * 100) / 100)});
  }
  const spoken = request.match(new RegExp(`\\bpronounce\\s+${word}\\s+as\\s+${quoted}([^"”’]{1,60}?)${quoted}[.\\s]*$`, 'iu'));
  if (spoken) return (s) => (hasWord(s, spoken[1]) ? {...s, say: {...s.say, [spoken[1]]: spoken[2].trim()}} : s);
  const spelled = request.match(new RegExp(`\\bspell\\s+${word}\\s+as\\s+${quoted}([^\\s"”’]{1,30})${quoted}(?:\\s+in\\s+(?:the\\s+)?captions?)?[.\\s]*$`, 'iu'));
  if (spelled) return (s) => (hasWord(s, spelled[1]) ? {...s, captionSpelling: {...s.captionSpelling, [spelled[1]]: spelled[2]}} : s);
  const swap = request.match(/\breplace\s+["“](.+?)["”]\s+with\s+["“](.*?)["”]/iu);
  if (swap) return (s) => {
    if (!s.narration.includes(swap[1])) return s;
    const narration = s.narration.replaceAll(swap[1], () => swap[2]);
    return narration.length >= LIMITS.narrationMin && narration.length <= LIMITS.narrationMax ? rewriteNarration(s, narration).scene : s;
  };
  return null;
}
const hasWord = (scene: Scene, word: string) => tokens(scene.narration).includes(word);
const tokens = (text: string): string[] => text.match(/[\p{L}\p{N}]+/gu) ?? [];

export const standInWriter: Writer = {
  standIn: true,
  async plan(job) {
    const topic = job.idea.topic.trim().replace(/[.?!]+$/, '');
    if (BROAD.test(topic) && !job.idea.notes.trim()) {
      return {problem: {code: 'needs-focus', message: `“${topic}” is too wide for one 60 to 90 second video. Pick one question inside it. Here are samples of a good size.`, ideas: sampleIdeas}};
    }
    const sample = SAMPLES.find((s) => s.match.test(topic));
    if (!sample) return {board: placeholder(job)};
    return {board: parseStoryboard({...sample.board, id: job.boardId, voice: job.voice, provenance: {script: 'stand-in'}})};
  },
  async revise({board, request, sceneId}) {
    const change = edit(request);
    if (!change) return say(CAN_DO);
    const scope = sceneId ?? sceneNamedIn(request, board);
    return {board: parseStoryboard({...board, scenes: board.scenes.map((s) => (!scope || s.id === scope ? change(s) : s))})};
  },
  async suggest() {
    return {text: 'The writer that would answer this is not connected yet. These are fixed samples, not a reply to your message.', ideas: sampleIdeas};
  },
};
