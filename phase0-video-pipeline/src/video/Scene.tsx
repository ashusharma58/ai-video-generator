import '@fontsource-variable/anek-latin';
import {useEffect, useState} from 'react';
import {AbsoluteFill, cancelRender, continueRender, delayRender, useCurrentFrame} from 'remotion';
import type {Visual} from '../contract';
import type {TimedScene} from '../timeline';
import {SceneProvider, useScene} from './motion';
import {color, font, layout, settle} from './theme';
import {Chart, Comparison, Diagram, Flow, Hook, Steps, Takeaway, TimelineBars} from './visuals';

export type SceneProps = {timed: TimedScene; footnote: string};

function VisualView({visual, title}: {visual: Visual; title: string}) {
  switch (visual.component) {
    case 'hook': return <Hook visual={visual} />;
    case 'diagram': return <Diagram visual={visual} />;
    case 'flow': return <Flow visual={visual} />;
    case 'steps': return <Steps visual={visual} />;
    case 'comparison': return <Comparison visual={visual} />;
    case 'timeline': return <TimelineBars visual={visual} />;
    case 'chart': return <Chart visual={visual} />;
    case 'takeaway': return <Takeaway visual={visual} title={title} />;
  }
}

function Captions() {
  const frame = useCurrentFrame();
  const {captions} = useScene();
  const caption = captions.find((c) => frame >= c.start && frame < c.end);
  if (!caption) return null;
  const spoken = caption.lines.flat().findLast((w) => frame >= w.start);
  return (
    <div style={{position: 'absolute', top: layout.captionTop, height: layout.captionHeight, left: 0, right: 0, display: 'grid', placeItems: 'center'}}>
      <div style={{background: color.ink, color: color.paper, borderRadius: 26, padding: '20px 38px 13px', fontSize: 52, fontWeight: 600, lineHeight: 1.2, textAlign: 'center', whiteSpace: 'nowrap'}}>
        {caption.lines.map((line, i) => (
          <div key={i}>{line.map((w, j) => <span key={j} style={{color: w === spoken ? color.marigold : color.paper}}>{j ? ' ' : ''}{w.text}</span>)}</div>
        ))}
      </div>
    </div>
  );
}

function useFontReady() {
  const [handle] = useState(() => delayRender('Loading the typeface'));
  useEffect(() => {
    document.fonts.load(`600 40px ${font}`, 'A₹').then((faces) => {
      if (!faces.length) throw new Error('The typeface did not load');
      continueRender(handle);
    }).catch(cancelRender);
  }, [handle]);
}

export function SceneView({timed, footnote}: SceneProps) {
  useFontReady();
  const frame = useCurrentFrame();
  const {scene, frames, nextContinues, last} = timed;
  const big = scene.visual.component === 'hook';
  const titleIn = settle(frame, 0, 14), out = last ? 1 : 1 - settle(frame, frames - 7, 7);
  // A hook is complete on frame 0, so the video never opens on a blank.
  const visualIn = scene.continues || big ? 1 : settle(frame, 0, 12);
  const titleP = big ? 1 : titleIn;
  return (
    <SceneProvider value={timed}>
      <AbsoluteFill style={{background: color.ground, color: color.ink, fontFamily: font}}>
        {scene.visual.component !== 'takeaway' && (
          <div style={{position: 'absolute', left: layout.left, top: layout.titleTop, width: layout.right - layout.left, height: big ? 330 : layout.titleHeight, fontSize: big ? 118 : 76, fontWeight: 740, lineHeight: 1.02, letterSpacing: '-0.02em', textWrap: 'balance', opacity: titleP * out, transform: `translateY(${(1 - titleP) * 22}px)`}}>{scene.title}</div>
        )}
        <div style={{position: 'absolute', left: layout.left, width: layout.right - layout.left, top: big ? 620 : layout.visualTop, bottom: 1920 - layout.visualBottom, opacity: visualIn * (nextContinues ? 1 : out)}}>
          <VisualView visual={scene.visual} title={scene.title} />
        </div>
        <Captions />
        <div style={{position: 'absolute', top: layout.noteTop, left: 0, right: 0, textAlign: 'center', fontSize: 28, fontWeight: 500, color: color.soft}}>{footnote}</div>
      </AbsoluteFill>
    </SceneProvider>
  );
}
