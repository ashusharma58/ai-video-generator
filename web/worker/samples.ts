import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {recordSample, voiceKeyOf, type VoiceSource} from '@video/pipeline/voice';
import {collections} from '../lib/db';
import {VOICES} from '../lib/records';
import {storage} from '../lib/storage';

/** Indian names, an amount and an acronym, because those are what a narrator has to get right. */
export const SAMPLE_TEXT = 'Namaste! Ananya pays thirty rupees for chai in Bengaluru, and the money reaches Mister Krishnan in seconds. Let us see how.';

/** Each voice is tried once per run, so a refused key is not asked again and again. */
const tried = new Set<string>();

/** Records a sample of each narrator, unless the current one was made with the same voice and words. */
export async function prepareSamples(source: VoiceSource, signal?: AbortSignal) {
  const {voiceSamples} = collections();
  for (const {id: voice} of VOICES) {
    const voiceKey = voiceKeyOf(voice, source), now = await voiceSamples.findOne({_id: voice});
    if ((now?.voiceKey === voiceKey && now.text === SAMPLE_TEXT) || tried.has(voiceKey)) continue;
    tried.add(voiceKey);
    const folder = await fs.mkdtemp(path.join(tmpdir(), 'voice-'));
    try {
      const local = path.join(folder, 'sample.mp3'), file = `voice-samples/${voice}-${randomUUID()}.mp3`;
      await recordSample(voice, source, SAMPLE_TEXT, local, signal);
      await storage().put(file, local, 'audio/mpeg');
      const old = await voiceSamples.findOneAndUpdate({_id: voice}, {$set: {voiceKey, voiceSource: source, text: SAMPLE_TEXT, file, recordedAt: new Date()}}, {upsert: true, returnDocument: 'before'});
      if (old) await storage().remove(old.file);
      console.log(`[samples] recorded ${voice}`);
    } catch (error) {
      if (signal?.aborted) return;
      console.error(`[samples] ${voice}: ${String((error as Error).message).split('\n')[0].slice(0, 200)}`);
    } finally {
      await fs.rm(folder, {recursive: true, force: true});
    }
  }
}
