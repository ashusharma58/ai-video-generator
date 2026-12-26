import {redirect} from 'next/navigation';
import {SignIn} from '@/components/SignIn';
import {currentUser, safeReturn} from '@/lib/session';

export const metadata = {title: 'Sign in'};
export default async function Page({searchParams}: {searchParams: Promise<{next?: string; password?: string}>}) {
  const {next, password} = await searchParams;
  const returnTo = safeReturn(next);
  if (await currentUser()) redirect(returnTo);
  return <SignIn returnTo={returnTo} passwordSaved={password === 'saved'} />;
}
