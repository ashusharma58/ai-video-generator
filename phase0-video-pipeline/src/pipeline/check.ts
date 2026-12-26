import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {FPS, HEIGHT, WIDTH, type Timeline} from '../timeline';

const exec = promisify(execFile);

/** Output validation (PRD 8.4, FR-10). Every check must pass before a file is offered. */
export async function checkOutput(file: string, timeline: Timeline) {
  const {stdout} = await exec('ffprobe', ['-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', file]);
  const info = JSON.parse(stdout) as {format: {duration: string; size: string}; streams: Record<string, string | number>[]};
  const video = info.streams.find((s) => s.codec_type === 'video');
  const audio = info.streams.find((s) => s.codec_type === 'audio');
  const seconds = Number(info.format.duration);
  // Decoding every frame catches damaged joins that the container header hides.
  const {stderr} = await exec('ffmpeg', ['-v', 'info', '-nostats', '-i', file, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'], {maxBuffer: 1 << 26});
  const decodeErrors = stderr.split('\n').filter((l) => /error|invalid|corrupt/i.test(l));
  const captions = timeline.scenes.flatMap((s) => s.captions.map((c) => ({...c, limit: s.frames})));
  const checks = {
    size1080x1920: video?.width === WIDTH && video.height === HEIGHT,
    h264: video?.codec_name === 'h264' && video.pix_fmt === 'yuv420p',
    frameRate: video?.avg_frame_rate === `${FPS}/1`,
    allFramesPresent: Number(video?.nb_read_packets) === timeline.frames,
    aacAudio: audio?.codec_name === 'aac',
    between60And90Seconds: seconds >= 60 && seconds <= 90.05,
    audioMatchesVideoLength: Math.abs(Number(audio?.duration) - Number(video?.duration)) < 0.1,
    decodesCleanly: decodeErrors.length === 0,
    captionsAtMostTwoLines: captions.every((c) => c.lines.length <= 2),
    captionsInsideScenes: captions.every((c) => c.start >= 0 && c.end > c.start && c.end <= c.limit),
  };
  return {passed: Object.values(checks).every(Boolean), checks, seconds, megabytes: Number(info.format.size) / 1e6, lufs: Number(stderr.match(/I:\s+(-?[\d.]+) LUFS/g)?.at(-1)?.match(/-?[\d.]+/)?.[0])};
}
