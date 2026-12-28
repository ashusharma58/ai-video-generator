import {collections} from '@/lib/db';

export const metadata = {title: 'Instagram data deletion'};
/** Public, because Meta gives this address to people who may not be able to sign in here. */
export default async function Page({params}: {params: Promise<{code: string}>}) {
  const found = await collections().deletions.findOne({_id: (await params).code});
  return (
    <main className="gate">
      <p className="wordmark">NamasteVideo<span>.ai</span></p>
      <h1>{found ? 'Your Instagram data was deleted' : 'No deletion with this code'}</h1>
      <p>{found ? `On ${found.at.toLocaleDateString('en-IN', {dateStyle: 'long', timeZone: 'Asia/Kolkata'})}, NamasteVideo deleted its connection to your Instagram account and the account details kept with your posts. Posts already on Instagram stay there until you delete them.`
        : 'Check the address you were given.'}</p>
    </main>
  );
}
