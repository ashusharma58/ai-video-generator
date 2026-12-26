import {Account} from '@/components/Account';
import {Header} from '@/components/Header';
import {preferredVoice} from '@/lib/projects';
import {requireUser} from '@/lib/session';

export const metadata = {title: 'Account'};
export default async function Page() {
  const user = await requireUser('/account');
  return <><Header name={user.name} /><Account email={user.email} voice={await preferredVoice(user.id)} /></>;
}
