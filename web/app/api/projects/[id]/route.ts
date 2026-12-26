import {endpoint} from '@/lib/http';
import {projectChange} from '@/lib/input';
import {deleteProject, projectView, updateProject} from '@/lib/projects';

type P = {id: string};
export const GET = endpoint<never, P>(null, ({ownerId, params}) => projectView(ownerId, params.id));
export const PATCH = endpoint<typeof projectChange, P>(projectChange, async ({ownerId, params, body}) => {
  await updateProject(ownerId, params.id, body);
  return projectView(ownerId, params.id);
});
export const DELETE = endpoint<never, P>(null, ({ownerId, params}) => deleteProject(ownerId, params.id));
