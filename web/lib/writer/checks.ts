import type {Storyboard} from '@video/contract';
import type {Idea, Problem} from '../records';

const NUMBER = String.raw`(?:\d+|one|two|three|four|five|six|seven|ten|fifteen|thirty|sixty|ninety)`;
const LENGTH_REQUEST = new RegExp(String.raw`\b(${NUMBER})[\s-]*(second|sec|minute|min)s?[\s-]+(?:long\s+)?(?:video|reel|explainer|short|clip)\b`, 'i');
const LANGUAGE_REQUEST = /\b(?:in|into)\s+(hindi|hinglish|tamil|telugu|marathi|bengali|bangla|gujarati|kannada|malayalam|punjabi|urdu|odia|assamese)\b/i;
const TIME_SENSITIVE = /\b(latest|breaking|today|yesterday|this (?:week|month|year)|current(?:ly)?|right now|news|recent(?:ly)?)\b/i;
const ONLY_ENGLISH = 'Videos are in English for now, spoken with an Indian accent. Hindi and other languages are not available yet.';

/** Requests V1 cannot do whichever writer is used (PRD 10). */
export function refuse(text: string): Problem | null {
  const language = text.match(LANGUAGE_REQUEST)?.[1];
  // Mostly another script means the narration would be expected in it too.
  const letters = text.match(/\p{L}/gu)?.length ?? 0, latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  if (language || (letters > 0 && latin < letters / 2)) {
    return {code: 'unsupported', message: `${ONLY_ENGLISH} Write the topic in English and it will be adapted.`};
  }
  return null;
}

/** Limits worth showing beside the storyboard, without stopping it. */
export function noticesFor(idea: Idea): string[] {
  const notices: string[] = [];
  const length = idea.topic.match(LENGTH_REQUEST);
  if (length) {
    notices.push(`You asked for a ${length[1]} ${length[2]} video. Videos run 60 to 90 seconds, so the idea was fitted to that.`);
  }
  if (TIME_SENSITIVE.test(idea.topic) && !idea.notes.trim()) {
    notices.push('This topic may depend on recent facts, and nothing was looked up online. Check the facts, or paste notes and write it again.');
  }
  return notices;
}

const WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** Finds "scene 3" or "scene three" so a typed request reaches the right scene. */
export function sceneNamedIn(request: string, board: Storyboard): string | null {
  const names = [...request.matchAll(/\bscene\s+(\d+|[a-z]+)\b/gi)].map((m) => Number(m[1]) || WORDS.indexOf(m[1].toLowerCase()) + 1);
  const found = new Set(names.filter((n) => n >= 1));
  return found.size === 1 ? board.scenes[[...found][0] - 1]?.id ?? null : null;
}
