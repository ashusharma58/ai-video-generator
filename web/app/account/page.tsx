import {Account} from '@/components/Account';
import {Header} from '@/components/Header';
import {instagramView, waitingPosts} from '@/lib/instagram/connection';
import {preferredVoice} from '@/lib/projects';
import {requireUser} from '@/lib/session';

export const metadata = {title: 'Account'};
export default async function Page() {
  const user = await requireUser('/account');
  const [voice, instagram, waiting] = await Promise.all([preferredVoice(user.id), instagramView(user.id), waitingPosts(user.id)]);
  return <><Header name={user.name} /><Account email={user.email} voice={voice} instagram={instagram} waitingPosts={waiting} /></>;
}
