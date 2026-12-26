'use client';
import dynamic from 'next/dynamic';
import type {TimedScene} from '@video/timeline';

type Props = {timed: TimedScene; playing?: boolean; onEnd?: () => void; label: string};
const Frame = dynamic(() => import('./SceneFrame').then((m) => m.SceneFrame), {ssr: false});

/** Draws a scene with the same code that will render the video. */
export function ScenePreview({label, ...props}: Props) {
  return <div className="frame" role="img" aria-label={label}><Frame {...props} /></div>;
}
