import {VoiceServiceError} from '@video/pipeline/voice';
import {LengthError} from '@video/timeline';
import type {JobProblem} from '../lib/records';
import {CheckError} from './make';

/** What went wrong, in the creator's terms, and whether trying again by ourselves could help. */
export function diagnose(error: unknown): {problem: JobProblem; transient: boolean} {
  if (error instanceof LengthError) {
    const short = error.seconds < 60, seconds = Math.round(error.seconds * 10) / 10;
    return {transient: false, problem: {code: 'length', retry: false,
      message: `Spoken aloud, this runs ${seconds} seconds, and videos run 60 to 90. ${short ? 'Add a little narration' : 'Trim some narration'} in a new version, then approve it.`}};
  }
  if (error instanceof CheckError) {
    return {transient: false, problem: {code: 'check', retry: true, message: 'The finished video did not pass its checks, so it is not offered here. Try again, or change the storyboard.'}};
  }
  if (error instanceof VoiceServiceError) {
    if ([401, 402, 403].includes(error.status)) {
      return {transient: false, problem: {code: 'voice-setup', retry: true, message: 'The voice service refused this app’s account. Whoever runs the app needs to check its key and plan. Your storyboard is safe.'}};
    }
    if (error.status < 500 && error.status !== 429 && error.status !== 408) {
      return {transient: false, problem: {code: 'voice-choice', retry: true, message: 'The chosen narrator is not available. Choose the other narrator on the Idea step, or try again later.'}};
    }
  }
  return {transient: true, problem: {code: 'unavailable', retry: true, message: 'The video could not be made this time. Your storyboard is safe, and finished parts are kept, so try again.'}};
}
