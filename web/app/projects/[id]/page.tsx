import {notFound, redirect} from 'next/navigation';
import {ownedProject} from '@/lib/projects';
import {requireUser} from '@/lib/session';
import {jobAndVideos} from '@/lib/videos';

/** Opens a video at the step it has reached. */
export default async function Page({params}: {params: Promise<{id: string}>}) {
  const {id} = await params;
  const user = await requireUser(`/projects/${id}`);
  const project = await ownedProject(user.id, id).catch(() => notFound());
  const {stage, posting} = project;
  if (posting === 'attention' || (posting && stage === 'ready')) redirect(`/projects/${id}/publish`);
  // Trouble opens wherever it happened.
  const video = stage === 'making' || stage === 'ready' || stage === 'approved' || (stage === 'attention' && (await jobAndVideos(user.id, id)).job?.state === 'failed');
  redirect(`/projects/${id}/${stage === 'idea' ? 'idea' : video ? 'video' : 'storyboard'}`);
}
