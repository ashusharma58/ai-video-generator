import {SetPassword} from '@/components/SetPassword';

export const metadata = {title: 'Choose a password'};
export default async function Page({searchParams}: {searchParams: Promise<{token?: string}>}) {
  return <SetPassword token={(await searchParams).token ?? ''} />;
}
