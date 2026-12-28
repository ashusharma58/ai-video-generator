import {collections} from './db';
import type {Voice, VoiceSampleView} from './records';
import {storage} from './storage';

/** The narrators that can be heard. The video worker records them, because it holds the voice service. */
export async function voiceSamples(): Promise<VoiceSampleView[]> {
  return (await collections().voiceSamples.find().toArray()).map((s) => ({voice: s._id, standIn: s.voiceSource === 'stand-in', recordedAt: s.recordedAt.toISOString()}));
}

export async function serveSample(voice: Voice, range: string | null): Promise<Response | null> {
  const {voiceSamples: samples} = collections(), sample = await samples.findOne({_id: voice});
  if (!sample) return null;
  const response = await storage().serve(sample.file, {range, type: 'audio/mpeg'});
  // Forgetting a lost file lets the worker record it again.
  if (!response) await samples.deleteOne({_id: voice, file: sample.file});
  return response;
}
