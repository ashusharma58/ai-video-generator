import type {Storyboard} from '@video/contract';

export type Voice = Storyboard['voice'];
export const VOICES: {id: Voice; label: string}[] = [
  {id: 'indian-english-female', label: 'Indian English, female'},
  {id: 'indian-english-male', label: 'Indian English, male'},
];
export const voiceLabel = (voice: Voice) => VOICES.find((v) => v.id === voice)!.label;

export const LIMITS = {topic: 2_000, audience: 200, notes: 20_000, title: 100, request: 1_000, narrationMin: 12, narrationMax: 600};

export type Idea = {topic: string; audience: string; notes: string};
export type IdeaSuggestion = {topic: string; angle: string; takeaway: string};

/** A one-word summary for the dashboard. The detail lives on each storyboard version. */
export type Stage = 'idea' | 'writing' | 'review' | 'approved' | 'attention';

export type ProjectDoc = {
  _id: string; ownerId: string;
  title: string; titleIsCustom: boolean;
  voice: Voice; idea: Idea;
  /** Counts saves of the fields above, to catch two tabs editing at once. */
  rev: number;
  stage: Stage;
  activeVersionId: string | null;
  /** The latest approval. It stays while a newer draft is being reviewed. */
  approvedVersionId: string | null;
  versionCount: number;
  createdAt: Date; updatedAt: Date;
};

export type Problem = {
  code: 'needs-focus' | 'question' | 'unsupported' | 'unavailable' | 'interrupted' | 'stale';
  message: string;
  ideas?: IdeaSuggestion[];
};

export type VersionDoc = {
  _id: string; ownerId: string; projectId: string;
  /** Given once the version has content, so people see 1, 2, 3 with no gaps. */
  number: number | null;
  parentId: string | null;
  origin: 'plan' | 'revision' | 'copy';
  state: 'planning' | 'review-ready' | 'approved' | 'superseded' | 'failed';
  input: Idea; voice: Voice;
  request: string | null; sceneId: string | null;
  /** The parent's `rev` when a revision was asked for. */
  sourceRev: number | null;
  board: Storyboard | null;
  /** Counts inline edits to this version. */
  rev: number;
  summary: string; changedScenes: string[]; notices: string[];
  /** Scenes where an inline edit removed the words a movement was tied to. */
  retimedScenes: string[];
  problem: Problem | null;
  createdAt: Date; approvedAt: Date | null;
};

export type MessageDoc = {
  _id: string; ownerId: string; projectId: string;
  role: 'user' | 'assistant'; text: string; ideas: IdeaSuggestion[]; standIn: boolean; createdAt: Date;
};
export type PreferenceDoc = {_id: string; voice: Voice};

// What the browser receives. Owner ids never leave the server.
export type VersionView = {
  id: string; number: number; origin: VersionDoc['origin']; state: VersionDoc['state'];
  request: string | null; summary: string; changedScenes: string[]; notices: string[]; retimedScenes: string[];
  input: Idea; board: Storyboard; rev: number; createdAt: string; approvedAt: string | null;
};
export type HistoryEntry = Pick<VersionView, 'id' | 'number' | 'origin' | 'state' | 'request' | 'summary' | 'createdAt' | 'approvedAt'>;
export type ProjectView = {
  id: string; title: string; voice: Voice; idea: Idea; rev: number; stage: Stage; updatedAt: string;
  active: VersionView | null;
  approvedVersionId: string | null;
  pending: {id: string; origin: VersionDoc['origin']; request: string | null; startedAt: string} | null;
  problem: (Problem & {origin: VersionDoc['origin']; request: string | null}) | null;
  history: HistoryEntry[];
  /** True while no Gemini key is configured. */
  standInWriter: boolean;
};
export type ProjectCard = {id: string; title: string; topic: string; stage: Stage; updatedAt: string; cover: Storyboard | null};
export type MessageView = Pick<MessageDoc, 'role' | 'text' | 'ideas' | 'standIn'> & {id: string};
