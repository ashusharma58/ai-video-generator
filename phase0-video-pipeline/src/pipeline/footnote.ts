import type {Storyboard} from '../contract';
import type {VoiceSource} from './voice';

/** The on-screen note: discloses AI narration, and marks anything that is only a stand-in. */
export function footnote(board: Storyboard, voice: VoiceSource) {
  const standIns = [board.provenance.script === 'stand-in' && 'script', voice === 'stand-in' && 'voice'].filter(Boolean);
  return standIns.length ? `Draft: stand-in ${standIns.join(' and ')}` : 'AI-generated narration';
}
