import type {Storyboard} from '@video/contract';

// Instagram's own limits, checked before anything is sent.
export const CAPTION = {characters: 2_200, hashtags: 30, mentions: 20};
const count = (text: string, sign: '#' | '@') => text.match(new RegExp(`(?<![\\p{L}\\p{N}_${sign}])${sign}[\\p{L}\\p{N}_]+`, 'gu'))?.length ?? 0;

/** Why Instagram would refuse this caption, or null. An empty caption is fine. */
export function captionProblem(text: string): string | null {
  if (text.length > CAPTION.characters) return `Instagram allows ${CAPTION.characters.toLocaleString('en-IN')} characters. This has ${text.length.toLocaleString('en-IN')}.`;
  const tags = count(text, '#'), people = count(text, '@');
  if (tags > CAPTION.hashtags) return `Instagram allows ${CAPTION.hashtags} hashtags. This has ${tags}.`;
  if (people > CAPTION.mentions) return `Instagram allows ${CAPTION.mentions} @ mentions. This has ${people}.`;
  return null;
}
/** A starting point made only from what the creator has already approved. */
export const suggestCaption = (board: Storyboard) => `${board.title}\n\nWhat you’ll learn: ${board.learningObjective}`;
