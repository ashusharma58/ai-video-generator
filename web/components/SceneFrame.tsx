'use client';
import {Player, Thumbnail, type PlayerRef} from '@remotion/player';
import {memo, useEffect, useRef} from 'react';
import {SceneView} from '@video/video/Scene';
import {FPS, HEIGHT, WIDTH, type TimedScene} from '@video/timeline';

const size = {compositionWidth: WIDTH, compositionHeight: HEIGHT, fps: FPS, style: {width: '100%'}};
/** Scenes fade out over their last frames; just before that, everything has appeared. */
const fullFrame = (timed: TimedScene) => Math.max(0, timed.frames - (timed.last ? 1 : 9));

function SceneFrameView({timed, playing = false, onEnd}: {timed: TimedScene; playing?: boolean; onEnd?: () => void}) {
  const player = useRef<PlayerRef>(null), ended = useRef(onEnd);
  useEffect(() => { ended.current = onEnd; });
  useEffect(() => {
    const current = player.current;
    if (!playing || !current) return;
    const done = () => ended.current?.();
    current.addEventListener('ended', done);
    current.play();
    return () => current.removeEventListener('ended', done);
  }, [playing]);
  const inputProps = {timed, footnote: ''};
  return playing
    ? <Player ref={player} component={SceneView} inputProps={inputProps} durationInFrames={timed.frames} acknowledgeRemotionLicense {...size} />
    : <Thumbnail component={SceneView} inputProps={inputProps} durationInFrames={timed.frames} frameToDisplay={fullFrame(timed)} {...size} />;
}
export const SceneFrame = memo(SceneFrameView);
