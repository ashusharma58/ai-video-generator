import {endpoint} from '@/lib/http';
import {voiceSamples} from '@/lib/voice-samples';

export const GET = endpoint(null, () => voiceSamples());
