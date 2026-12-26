import {endpoint} from '@/lib/http';
import {createProject, FILTERS, listProjects, type FilterName} from '@/lib/projects';

export const GET = endpoint(null, ({ownerId, url}) => {
  const filter = url.searchParams.get('filter') ?? 'all';
  return listProjects(ownerId, Object.hasOwn(FILTERS, filter) ? (filter as FilterName) : 'all', url.searchParams.get('cursor') ?? undefined);
});
export const POST = endpoint(null, ({ownerId}) => createProject(ownerId));
