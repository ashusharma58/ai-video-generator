import {Dashboard} from '@/components/Dashboard';
import {Header} from '@/components/Header';
import {listProjects} from '@/lib/projects';
import {requireUser} from '@/lib/session';

export const metadata = {title: 'Your videos'};
export default async function Page() {
  const user = await requireUser('/');
  return <><Header name={user.name} /><Dashboard initial={await listProjects(user.id, 'all')} /></>;
}
