import {collections} from '@/lib/db';
import {readMediaPass} from '@/lib/instagram/secrets';
import {storage} from '@/lib/storage';

/**
 * Lets Instagram download the video of one post, for as long as that post is being prepared.
 * Used only when files are kept in a folder. R2 gives out its own addresses.
 */
export async function GET(request: Request, {params}: {params: Promise<{pass: string}>}) {
  const postId = readMediaPass((await params).pass);
  const post = postId && await collections().posts.findOne({_id: postId, state: {$in: ['preparing', 'publishing', 'unknown']}});
  const file = post && await storage().serve(post.file, {range: request.headers.get('range'), type: 'video/mp4'});
  return file || new Response(null, {status: 404});
}
