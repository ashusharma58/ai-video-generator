import {geminiWriter} from './gemini';
import {standInWriter} from './stand-in';
import type {Writer} from './types';

export const hasGemini = () => Boolean(process.env.GEMINI_API_KEY);
export const writer = (): Writer => (hasGemini() ? geminiWriter : standInWriter);
