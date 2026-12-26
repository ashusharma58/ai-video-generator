import {notFound} from 'next/navigation';
import type {ReactNode} from 'react';
import {Workspace} from '@/components/workspace/Workspace';
import {Problematic} from '@/lib/http';
import {projectView} from '@/lib/projects';
import {requireUser} from '@/lib/session';

export const metadata = {title: 'Video'};
export default async function Layout({children, params}: {children: ReactNode; params: Promise<{id: string}>}) {
  const {id} = await params;
  const user = await requireUser(`/projects/${id}`);
  const view = await projectView(user.id, id).catch((error) => { if (error instanceof Problematic && error.status === 404) notFound(); throw error; });
  return <Workspace key={id} initial={view} user={{id: user.id, name: user.name}}>{children}</Workspace>;
}
