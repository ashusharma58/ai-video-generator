import {headers} from 'next/headers';
import {redirect} from 'next/navigation';
import {auth} from './auth';

export type SignedIn = {id: string; email: string; name: string};

export async function currentUser(): Promise<SignedIn | null> {
  // Asked for first, so that `next build` sees a page that needs a visitor and leaves it for later.
  const sent = await headers();
  const session = await auth().api.getSession({headers: sent});
  return session ? {id: session.user.id, email: session.user.email, name: session.user.name} : null;
}

/** For pages: sends signed-out visitors to sign in and back again. */
export async function requireUser(returnTo: string): Promise<SignedIn> {
  return (await currentUser()) ?? redirect(`/sign-in?next=${encodeURIComponent(returnTo)}`);
}

/** Only a path inside this app may follow sign-in. */
export const safeReturn = (next: unknown) =>
  typeof next === 'string' && /^\/(?![/\\])[^\\\s]*$/.test(next) ? next : '/';
