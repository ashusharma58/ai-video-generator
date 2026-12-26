import {createContext, useContext, type CSSProperties, type ReactNode} from 'react';
import {useCurrentFrame} from 'remotion';
import type {TimedScene} from '../timeline';
import {color, settle} from './theme';

const SceneContext = createContext<TimedScene | null>(null);
export const SceneProvider = SceneContext.Provider;

export function useScene() {
  const timed = useContext(SceneContext);
  if (!timed) throw new Error('useScene needs a SceneProvider');
  return timed;
}

/** Joins the scene's approved events to the frames their words are spoken on. */
export function useMotion() {
  const frame = useCurrentFrame();
  const {scene, cues} = useScene();
  const events = scene.events.map((event, i) => ({...event, frame: cues[i].frame, frames: cues[i].frames}));
  const of = (target: string, action: string) => events.filter((e) => e.target === target && e.action === action);
  return {
    frame,
    events,
    of,
    /** 0 to 1. Objects with no reveal event are present from the first frame. */
    shown: (id: string) => {
      const [reveal] = of(id, 'reveal');
      return reveal ? settle(frame, reveal.frame, reveal.frames) : 1;
    },
    /** 0 to 1 while the narration is talking about this object. */
    stressed: (id: string) => Math.max(0, ...of(id, 'emphasize').map((e) =>
      settle(frame, e.frame, 8) - settle(frame, e.frame + e.frames - 8, 8))),
  };
}

/** Fades and lifts an object into place, and rings it while it is being discussed. */
export function Appear({id, children, style, ring = 30}: {id: string; children: ReactNode; style?: CSSProperties; ring?: number}) {
  const {shown, stressed} = useMotion();
  const p = shown(id), s = stressed(id);
  return (
    <div style={{opacity: p, transform: `translateY(${(1 - p) * 26}px)`, borderRadius: ring, boxShadow: `0 0 0 ${7 * s}px ${color.marigold}`, ...style}}>
      {children}
    </div>
  );
}
