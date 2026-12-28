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
export type Stage = 'idea' | 'writing' | 'review' | 'approved' | 'making' | 'ready' | 'attention';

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
  /** The newest finished video. It stays available while a newer one is being made. */
  latestVideoId?: string | null;
  /** The finished video the creator last approved for posting. */
  approvedVideoId?: string | null;
  /** Where its Instagram post stands, for the dashboard. Separate from `stage`: a new draft can be written while an older video waits to be posted. */
  posting?: Posting | null;
  /** When any of its videos last went out. */
  publishedAt?: Date | null;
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
  /** Asked for from the finished video: make it again by itself, unless spoken words change. */
  fromVideo?: boolean;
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

/** The steps a creator sees while a video is made, in order. */
export const JOB_STAGES = ['preparing', 'narration', 'timing', 'rendering', 'checking'] as const;
export type JobStage = (typeof JOB_STAGES)[number];
export type JobProblem = {
  code: 'length' | 'voice-setup' | 'voice-choice' | 'check' | 'interrupted' | 'unavailable';
  message: string;
  /** Whether trying the same version again could work. */
  retry: boolean;
  /** `length` only: how long the spoken video would be. */
  seconds?: number;
};
export type VideoJobDoc = {
  _id: string; ownerId: string; projectId: string;
  /** The approved version this makes. It never changes, whatever is edited meanwhile. */
  versionId: string; versionNumber: number;
  state: 'queued' | 'running' | 'cancel-requested' | 'cancelled' | 'succeeded' | 'failed';
  /** True until the job ends. A unique index on it allows one at a time per project. */
  active: boolean;
  stage: JobStage; scenesDone: number; scenesTotal: number;
  attempt: number;
  /** A retry waits until then. */
  notBefore: Date;
  /** Who is working on it, and until when that claim holds without a sign of life. */
  workerId: string | null; leaseUntil: Date | null;
  problem: JobProblem | null;
  createdAt: Date; endedAt: Date | null;
};
export type VideoDoc = {
  _id: string; ownerId: string; projectId: string;
  versionId: string; versionNumber: number; jobId: string;
  /** Storage keys. */
  file: string; timeline: string;
  sha256: string; bytes: number; seconds: number;
  voice: Voice; voiceSource: 'elevenlabs' | 'stand-in'; voiceKey: string; script: Storyboard['provenance'];
  scenes: {id: string; title: string; start: number}[];
  checks: Record<string, boolean>;
  /** The file has gone from storage, so it has to be made again. */
  missing: boolean;
  /** When the creator approved this exact video for posting. */
  approvedAt?: Date | null;
  createdAt: Date;
};
/** Every stored file. Written before the upload, so nothing in storage is ever unaccounted for. */
export type AssetDoc = {_id: string; ownerId: string; projectId: string; doomed: boolean; createdAt: Date};
export type WorkerDoc = {_id: string; seenAt: Date};

/** A short recording of each narrator. It belongs to the app, not to a person. */
export type VoiceSampleDoc = {_id: Voice; voiceKey: string; voiceSource: VideoDoc['voiceSource']; text: string; file: string; recordedAt: Date};

export type PreferenceDoc = {_id: string; voice?: Voice; timezone?: string};

export type Posting = 'scheduled' | 'posting' | 'published' | 'attention';
/** One person's Instagram account. Its record goes when they disconnect. */
export type ConnectionDoc = {
  /** The owner. One connection each. */
  _id: string;
  /** The professional account's id. A unique index allows each account one owner here. */
  userId: string;
  /** Meta's other id for the same person, which it uses when they remove the app. */
  appScopedId: string;
  username: string; type: string; practice: boolean;
  /** Encrypted. Null once Instagram has said it no longer works. */
  token: string | null;
  state: 'connected' | 'reconnect';
  expiresAt: Date; renewAfter: Date;
  /** Changes with every sign-in, so slow work with an old token cannot touch a newer connection. */
  grantId: string; connectedAt: Date;
};
export type ConnectStateDoc = {_id: string; ownerId: string; returnTo: string; expiresAt: Date};
/** What someone can check after asking Meta to have their data deleted. */
export type DeletionDoc = {_id: string; at: Date};

export type PostProblem = {
  code: 'late' | 'disconnected' | 'reconnect' | 'other-account' | 'missing' | 'daily-limit' | 'restricted' | 'rejected' | 'fetch' | 'busy' | 'processing' | 'setup' | 'not-posted' | 'access';
  message: string;
};
/**
 * One decision to post one video to one account. Everything that was approved is copied in,
 * so later edits, new videos and new connections cannot change it.
 */
export type PostDoc = {
  _id: string; ownerId: string; projectId: string;
  /** Made by the browser for each decision, so that a repeated click finds this post instead of making another. */
  requestId: string;
  /**
   * `publishing` is set just before the one call that makes it public. From there it only ever
   * becomes `published`, or `unknown` until Instagram has been asked what happened.
   */
  state: 'scheduled' | 'preparing' | 'publishing' | 'unknown' | 'published' | 'attention' | 'cancelled';
  /** True until it is published or cancelled. A unique index allows one at a time per project. */
  live: boolean;
  rev: number;
  videoId: string; versionNumber: number; file: string;
  coverScene: string; coverMs: number; caption: string;
  destination: {userId: string; username: string; practice: boolean};
  dueAt: Date;
  /** The timezone it was scheduled in. Null for posting straight away. */
  timezone: string | null;
  /** Instagram's id for the uploaded, not yet public video. It can be published once only. */
  uploadId: string | null; uploadedAt: Date | null;
  submittedAt: Date | null;
  /** How often this stage has been checked or tried. */
  tries: number;
  mediaId: string | null; permalink: string | null; captionMissing: boolean;
  problem: PostProblem | null;
  notBefore: Date; workerId: string | null; leaseUntil: Date | null;
  createdAt: Date; publishedAt: Date | null;
};

// What the browser receives. Owner ids never leave the server.
export type VersionView = {
  id: string; number: number; origin: VersionDoc['origin']; state: VersionDoc['state'];
  request: string | null; summary: string; changedScenes: string[]; notices: string[]; retimedScenes: string[];
  input: Idea; board: Storyboard; rev: number; createdAt: string; approvedAt: string | null;
};
export type HistoryEntry = Pick<VersionView, 'id' | 'number' | 'origin' | 'state' | 'request' | 'summary' | 'createdAt' | 'approvedAt'>;
/** One request about the storyboard or the video, and what came of it. */
export type TalkEntry = {
  id: string; request: string | null; sceneId: string | null; number: number | null; createdAt: string;
  state: 'working' | 'done' | 'question' | 'failed'; reply: string;
};
export type VoiceSampleView = {voice: Voice; standIn: boolean; recordedAt: string};
export type JobView = Pick<VideoJobDoc, 'versionId' | 'versionNumber' | 'state' | 'active' | 'stage' | 'scenesDone' | 'scenesTotal' | 'attempt' | 'problem'> & {
  id: string;
  /** Why nothing is happening yet: every worker is busy, none is running, or a retry is waiting. */
  waiting: 'busy' | 'no-worker' | 'retry' | null;
};
export type VideoView = Pick<VideoDoc, 'versionId' | 'versionNumber' | 'bytes' | 'seconds' | 'voice' | 'scenes' | 'missing'> & {
  id: string; createdAt: string; approved: boolean; standInVoice: boolean; standInScript: boolean;
};
export type InstagramView = {
  /** Why nobody can connect or post in this copy of the app, or null when they can. */
  unavailable: string | null;
  practice: boolean;
  account: {id: string; username: string; type: string; needsReconnect: boolean} | null;
};
export type PostView = Pick<PostDoc, 'state' | 'live' | 'rev' | 'videoId' | 'versionNumber' | 'coverScene' | 'caption' | 'timezone' | 'permalink' | 'captionMissing' | 'problem'> & {
  id: string; username: string; accountId: string; practice: boolean; dueAt: string; publishedAt: string | null;
};
export type PublishingView = {
  approvedVideoId: string | null; suggestedCaption: string;
  /** Newest first. At most one is live. */
  posts: PostView[];
  instagram: InstagramView;
  /** The timezone last used for scheduling. */
  timezone: string | null;
  /** False while nothing is running that could send posts. */
  senderRunning: boolean;
};
export type ProjectView = {
  id: string; title: string; voice: Voice; idea: Idea; rev: number; stage: Stage; updatedAt: string;
  active: VersionView | null;
  approvedVersionId: string | null;
  pending: {id: string; origin: VersionDoc['origin']; request: string | null; startedAt: string} | null;
  problem: (Problem & {origin: VersionDoc['origin']; request: string | null}) | null;
  history: HistoryEntry[];
  /** Requests about the current storyboard, oldest first. */
  talk: TalkEntry[];
  /** The running video job, or the last one if it did not succeed. */
  job: JobView | null;
  /** Finished videos, newest first. */
  videos: VideoView[];
  /** True while no Gemini key is configured. */
  standInWriter: boolean;
  publishing: PublishingView;
};
export type CardPost = {posting: Posting; dueAt: string | null; timezone: string | null; username: string; practice: boolean};
export type ProjectCard = {post: CardPost | null; id: string; title: string; topic: string; stage: Stage; updatedAt: string; cover: Storyboard | null; videoId: string | null};
/** Where the browser plays or downloads a video. The server checks who is asking. */
export const videoFile = (projectId: string, videoId: string, download = false) =>
  `/api/projects/${projectId}/videos/${videoId}/file${download ? '?download' : ''}`;
export type MessageView = Pick<MessageDoc, 'role' | 'text' | 'ideas' | 'standIn'> & {id: string};
/** The date changes the address when a sample is recorded again, so an old one is never replayed. */
export const voiceSampleFile = (voice: Voice, recordedAt: string) => `/api/voices/${voice}/sample?at=${encodeURIComponent(recordedAt)}`;
