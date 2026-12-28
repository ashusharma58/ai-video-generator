import type {Storyboard} from '@video/contract';

/** The middle of the 60 to 90 seconds allowed, which leaves room for the voice to differ from the estimate. */
const AIM = 76;
/** A request, in the creator's voice, that asks the writer to bring the length into range. */
export function lengthRequest(board: Storyboard, seconds: number): string {
  const words = board.scenes.reduce((n, s) => n + s.narration.split(/\s+/).length, 0);
  const by = Math.max(5, Math.round(Math.abs(words * (AIM / seconds - 1)) / 5) * 5);
  return seconds > AIM
    ? `The narration runs about ${Math.round(seconds)} seconds, which is too long. Take out about ${by} words and keep the meaning.`
    : `The narration runs about ${Math.round(seconds)} seconds, which is too short. Add about ${by} words that explain the idea better, without padding.`;
}
