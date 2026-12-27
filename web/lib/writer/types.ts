import type {Storyboard} from '@video/contract';
import type {Exchange} from '@video/pipeline/plan';
import type {Idea, IdeaSuggestion, Problem, Voice} from '../records';

export type PlanJob = {boardId: string; idea: Idea; voice: Voice};
export type RevisionJob = {board: Storyboard; request: string; sceneId: string | null; earlier?: Exchange[]};
/** Either a storyboard, or a plain-language reason there isn't one. */
export type WriterResult = {board: Storyboard; /** Things the creator should check. */ concerns?: string[]} | {problem: Problem};
export type ChatTurn = {role: 'user' | 'assistant'; text: string; ideas: IdeaSuggestion[]};

export type Writer = {
  standIn: boolean;
  plan(job: PlanJob): Promise<WriterResult>;
  revise(job: RevisionJob): Promise<WriterResult>;
  suggest(turns: ChatTurn[], idea: Idea): Promise<{text: string; ideas: IdeaSuggestion[]}>;
};
