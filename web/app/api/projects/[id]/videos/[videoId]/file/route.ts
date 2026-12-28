import {record} from '@/lib/events';
import {endpoint, Problematic} from '@/lib/http';
import {ownedProject} from '@/lib/projects';
import {storage} from '@/lib/storage';
import {markMissing, ownedVideo} from '@/lib/videos';

const fileName = (title: string, version: number) =>
  `${title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'video'}-v${version}.mp4`;

/** Plays or downloads a finished video. Ownership is checked on every request, before any storage link is made. */
export const GET = endpoint<never, {id: string; videoId: string}>(null, async ({ownerId, params, url, request}) => {
  const video = await ownedVideo(ownerId, params.id, params.videoId);
  const downloadAs = url.searchParams.has('download') ? fileName((await ownedProject(ownerId, params.id)).title, video.versionNumber) : undefined;
  const response = await storage().serve(video.file, {range: request.headers.get('range'), type: 'video/mp4', downloadAs});
  if (response) {
    if (downloadAs) record('video.downloaded', {ownerId, projectId: params.id, versionId: video.versionId, videoId: video._id});
    return response;
  }
  await markMissing(video);
  throw new Problematic(410, 'missing', 'The file for this video is gone. Make the video again from its storyboard.');
});
