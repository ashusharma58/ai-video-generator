import {createAuthClient} from 'better-auth/react';
import {forgetEverything} from './unsaved';

export const authClient = createAuthClient();

export async function signOut(): Promise<boolean> {
  const {error} = await authClient.signOut();
  if (error) return false;
  forgetEverything();
  // A full load drops every page the router has cached for this person.
  window.location.assign('/sign-in');
  return true;
}
