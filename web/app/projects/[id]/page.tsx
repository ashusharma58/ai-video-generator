import {notFound, redirect} from 'next/navigation';
import {ownedProject} from '@/lib/projects';
import {requireUser} from '@/lib/session';

/** Opens a video at the step it has reached. */
export default async function Page({params}: {params: Promise<{id: string}>}) {
  const {id} = await params;
  const user = await requireUser(`/projects/${id}`);
  const project = await ownedProject(user.id, id).catch(() => notFound());
  redirect(`/projects/${id}/${project.stage === 'idea' ? 'idea' : 'storyboard'}`);
}
