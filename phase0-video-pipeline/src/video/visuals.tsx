import type {CSSProperties, ReactNode} from 'react';
import type {VisualOf} from '../contract';
import {Icon} from './Icon';
import {Appear, useMotion, useScene} from './motion';
import {color, layout, settle, toneFill, toneStrong, travel} from './theme';

const WIDTH = layout.right - layout.left;
const HEIGHT = layout.visualBottom - layout.visualTop;
const useLabel = () => {
  const {scene} = useScene();
  return (size: number, weight = 640): CSSProperties => ({fontSize: size * scene.labelScale, fontWeight: weight, lineHeight: 1.12});
};
const tile = (size: number): CSSProperties => ({
  width: size, height: size, borderRadius: size * 0.24, background: color.paper, display: 'grid', placeItems: 'center',
});
/** An empty slot for something that has not been introduced yet. */
const ghost = (opacity: number): CSSProperties => ({background: 'transparent', boxShadow: `inset 0 0 0 5px ${color.rule}`, opacity});
const Centre = ({children, gap}: {children: ReactNode; gap: number}) => (
  <div style={{height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap}}>{children}</div>
);

export function Hook({visual}: {visual: VisualOf<'hook'>}) {
  const label = useLabel();
  const size = visual.icons.length === 1 ? 420 : visual.icons.length === 2 ? 330 : 250;
  return (
    <div style={{height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-around'}}>
      {visual.icons.map((o) => (
        <Appear key={o.id} id={o.id} ring={size * 0.24} style={{textAlign: 'center'}}>
          <div style={tile(size)}><Icon name={o.icon} tone={o.tone} size={size * 0.72} /></div>
          {o.label && <div style={{...label(46), marginTop: 22}}>{o.label}</div>}
        </Appear>
      ))}
    </div>
  );
}

type Box = {x: number; y: number; halfWidth: number; top: number; bottom: number};
/** The point where a line from a node's centre leaves the node and its label. */
function edgeOf(box: Box, towards: Box, gap: number) {
  const dx = towards.x - box.x, dy = towards.y - box.y;
  const vertical = dy > 0 ? box.bottom + gap : box.top + gap;
  const t = Math.min(dx ? (box.halfWidth + gap) / Math.abs(dx) : Infinity, dy ? vertical / Math.abs(dy) : Infinity);
  return {x: box.x + dx * t, y: box.y + dy * t};
}

export function Diagram({visual}: {visual: VisualOf<'diagram'>}) {
  const {scene} = useScene();
  const {frame, of, shown, stressed} = useMotion();
  const label = useLabel();
  const size = visual.nodes.length <= 3 ? 230 : 184;
  const rows = [...new Set(visual.nodes.map((n) => n.row))].sort();
  const noteSpace = visual.note ? 96 : 0;
  const pitch = (HEIGHT - noteSpace) / rows.length;
  const boxes = new Map(visual.nodes.map((n): [string, Box] => [n.id, {
    x: 150 + (n.col - 1) * 310, y: pitch * (rows.indexOf(n.row) + 0.5) - 28,
    halfWidth: size / 2, top: size / 2, bottom: size / 2 + 12 + 46 * scene.labelScale,
  }]));

  return (
    <div style={{position: 'relative', height: '100%'}}>
      <svg width={WIDTH} height={HEIGHT} style={{position: 'absolute', inset: 0, overflow: 'visible'}}>
        <defs>
          <marker id="head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M1 1 8.5 5 1 9" fill="none" stroke={color.ink} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>
        {visual.links.map((link) => {
          const p = shown(link.id);
          const a = edgeOf(boxes.get(link.from)!, boxes.get(link.to)!, 14), b = edgeOf(boxes.get(link.to)!, boxes.get(link.from)!, 18);
          const [block] = of(link.id, 'block');
          const crossed = block ? settle(frame, block.frame, block.frames) : 0;
          const mid = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
          const arm = 34 * crossed;
          return (
            <g key={link.id}>
              {p > 0 && <line x1={a.x} y1={a.y} x2={a.x + (b.x - a.x) * p} y2={a.y + (b.y - a.y) * p} stroke={color.ink} strokeOpacity={1 - crossed * 0.65} strokeWidth={6} strokeLinecap="round" markerEnd={p > 0.15 ? 'url(#head)' : undefined} />}
              {crossed > 0 && <path d={`M${mid.x - arm} ${mid.y - arm}L${mid.x + arm} ${mid.y + arm}M${mid.x + arm} ${mid.y - arm}L${mid.x - arm} ${mid.y + arm}`} stroke={color.stop} strokeWidth={13} strokeLinecap="round" />}
            </g>
          );
        })}
      </svg>
      {visual.placeholders && visual.nodes.map((n) => {
        const box = boxes.get(n.id)!;
        return <div key={n.id} style={{...tile(size), ...ghost(1 - shown(n.id)), position: 'absolute', left: box.x - size / 2, top: box.y - size / 2}} />;
      })}
      {visual.nodes.map((n) => {
        const box = boxes.get(n.id)!, p = shown(n.id), s = stressed(n.id);
        return (
          <div key={n.id} style={{position: 'absolute', left: box.x - 155, top: box.y - size / 2, width: 310, display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: p, transform: `translateY(${(1 - p) * 26}px)`}}>
            <div style={{...tile(size), boxShadow: `0 0 0 ${8 * s}px ${color.marigold}`}}><Icon name={n.icon} tone={n.tone} size={size * 0.72} /></div>
            <div style={{...label(40), marginTop: 12, whiteSpace: 'nowrap'}}>{n.label}</div>
          </div>
        );
      })}
      {visual.links.filter((l) => l.label).map((link) => {
        const a = boxes.get(link.from)!, b = boxes.get(link.to)!;
        return <div key={link.id} style={{position: 'absolute', left: (a.x + b.x) / 2, top: (a.y + b.y) / 2 - 78, transform: 'translate(-50%,-50%)', opacity: shown(link.id), ...label(36), color: color.soft, whiteSpace: 'nowrap'}}>{link.label}</div>;
      })}
      {visual.links.flatMap((link) => of(link.id, 'send').map((e) => {
        const from = boxes.get(e.reverse ? link.to : link.from)!, to = boxes.get(e.reverse ? link.from : link.to)!;
        const a = edgeOf(from, to, 26), b = edgeOf(to, from, 10);
        const p = travel(frame, e.frame, e.frames);
        const visible = settle(frame, e.frame, 6) - settle(frame, e.frame + e.frames - 3, 9);
        const money = e.token!.kind === 'money';
        return (
          <div key={e.id} style={{position: 'absolute', left: a.x + (b.x - a.x) * p, top: a.y + (b.y - a.y) * p, transform: `translate(-50%,-50%) scale(${0.7 + visible * 0.3})`, opacity: visible, background: money ? color.marigold : color.ink, color: money ? color.ink : color.paper, borderRadius: 40, padding: '14px 30px 10px', whiteSpace: 'nowrap', ...label(42, 700)}}>
            {e.token!.text}
          </div>
        );
      }))}
      {visual.note && (
        <div style={{position: 'absolute', left: 0, right: 0, bottom: 0, display: 'flex', justifyContent: 'center'}}>
          <Appear id={visual.note.id} style={{background: color.tealTint, borderRadius: 22, padding: '18px 34px 13px', ...label(42)}} ring={22}>{visual.note.text}</Appear>
        </div>
      )}
    </div>
  );
}

export function Flow({visual}: {visual: VisualOf<'flow'>}) {
  const {shown} = useMotion();
  const label = useLabel();
  const size = 150, pitch = HEIGHT / visual.stages.length, x = 90 + size / 2;
  return (
    <div style={{position: 'relative', height: '100%'}}>
      <svg width={WIDTH} height={HEIGHT} style={{position: 'absolute', inset: 0}}>
        {visual.stages.slice(1).map((stage, i) => {
          const from = pitch * (i + 0.5) + size / 2 + 12, to = pitch * (i + 1.5) - size / 2 - 12, p = shown(stage.id);
          const y = from + (to - from) * p;
          return p > 0 && <path key={stage.id} d={`M${x} ${from}V${y}M${x - 13} ${y - 13}L${x} ${y}L${x + 13} ${y - 13}`} fill="none" stroke={color.ink} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />;
        })}
      </svg>
      {visual.stages.map((stage, i) => (
        <div key={stage.id} style={{...tile(size), ...ghost(1 - shown(stage.id)), position: 'absolute', left: 90, top: pitch * (i + 0.5) - size / 2}} />
      ))}
      {visual.stages.map((stage, i) => (
        <Appear key={stage.id} id={stage.id} ring={36} style={{position: 'absolute', left: 90, right: 40, top: pitch * (i + 0.5) - size / 2, height: size, display: 'flex', alignItems: 'center', gap: 44}}>
          <div style={{...tile(size), flex: 'none'}}><Icon name={stage.icon} tone={stage.tone} size={size * 0.72} /></div>
          <div>
            <div style={label(62, 700)}>{stage.label}</div>
            {stage.detail && <div style={{...label(40, 480), color: color.soft, marginTop: 4}}>{stage.detail}</div>}
          </div>
        </Appear>
      ))}
    </div>
  );
}

export function Steps({visual}: {visual: VisualOf<'steps'>}) {
  const {shown} = useMotion();
  const label = useLabel();
  return (
    <Centre gap={28}>
      {visual.items.map((item, i) => (
        <div key={item.id} style={{position: 'relative'}}>
          <div style={{position: 'absolute', inset: 0, borderRadius: 34, ...ghost(1 - shown(item.id))}} />
          <Appear id={item.id} ring={34} style={{background: color.paper, borderRadius: 34, padding: '46px 40px', display: 'flex', alignItems: 'center', gap: 36}}>
            <div style={{fontSize: 120, fontWeight: 760, lineHeight: 0.8, paddingTop: 14, width: 78, color: color.teal, fontVariantNumeric: 'tabular-nums'}}>{i + 1}</div>
            <div style={{flex: 1}}>
              <div style={{...label(50, 680), textWrap: 'balance'}}>{item.label}</div>
              {item.detail && <div style={{...label(38, 480), color: color.soft, marginTop: 6}}>{item.detail}</div>}
            </div>
            <Icon name={item.icon} tone={item.tone} size={136} />
          </Appear>
        </div>
      ))}
    </Centre>
  );
}

export function Comparison({visual}: {visual: VisualOf<'comparison'>}) {
  const {shown} = useMotion();
  const label = useLabel();
  const sides = ['left', 'right'] as const;
  const totals = sides.map((s) => visual.blocks.filter((b) => b.side === s).reduce((n, b) => n + b.value, 0));
  const scale = 520 / Math.max(1, ...totals);
  // Without blocks to stand on the floor of the panel, panels shrink to their text.
  const amounts = visual.blocks.length > 0;
  return (
    <div style={{height: '100%', display: 'grid', alignContent: amounts ? 'stretch' : 'center', gridTemplateColumns: '1fr 1fr', gap: 28}}>
      {sides.map((side) => {
        const tone = side === 'left' ? 'teal' : 'marigold';
        return (
          <Appear key={side} id={side} ring={40} style={{background: color.paper, borderRadius: 40, padding: '36px 32px', display: 'flex', flexDirection: 'column'}}>
            <Icon name={visual[side].icon} tone={tone} size={amounts ? 132 : 210} />
            <div style={{...label(58, 720), marginTop: 22}}>{visual[side].heading}</div>
            {visual[side].caption && <div style={{...label(38, 480), color: color.soft, marginTop: 6}}>{visual[side].caption}</div>}
            <div style={{marginTop: 30, display: 'flex', flexDirection: 'column', gap: 24}}>
              {visual.points.filter((p) => p.side === side).map((p) => (
                <Appear key={p.id} id={p.id} ring={20} style={{background: toneFill[tone], borderRadius: 20, padding: '30px 26px 24px', ...label(47)}}>{p.text}</Appear>
              ))}
            </div>
            <div style={{marginTop: 'auto', display: 'flex', flexDirection: 'column-reverse', gap: 5}}>
              {visual.blocks.filter((b) => b.side === side).map((b) => (
                <div key={b.id} style={{height: b.value * scale * shown(b.id), overflow: 'hidden', borderRadius: 12, background: b.accent ? toneStrong[tone] : toneFill[tone], color: b.accent && tone === 'teal' ? color.paper : color.ink, display: 'grid', placeItems: 'center', ...label(b.value * scale < 56 ? 34 : 44, 680)}}>
                  <span style={{lineHeight: 1, transform: 'translateY(8%)'}}>{b.label}</span>
                </div>
              ))}
            </div>
          </Appear>
        );
      })}
    </div>
  );
}

export function TimelineBars({visual}: {visual: VisualOf<'timeline'>}) {
  const {shown} = useMotion();
  const label = useLabel();
  const max = Math.max(...visual.points.map((p) => p.value)), first = visual.points[0].value;
  const full = 520, base = HEIGHT - 110, slot = WIDTH / visual.points.length, bar = Math.min(210, slot - 60);
  const levelY = base - (first / max) * full;
  const lastShown = visual.points.reduce((n, p, i) => (i ? n + shown(p.id) : 0), 0) / (visual.points.length - 1);
  return (
    <div style={{position: 'relative', height: '100%'}}>
      {visual.points.map((p, i) => {
        const grown = shown(p.id), height = (p.value / max) * full * grown, plain = Math.min(height, (first / max) * full);
        const left = slot * i + (slot - bar) / 2;
        return (
          <div key={p.id}>
            <div style={{position: 'absolute', left, width: bar, bottom: HEIGHT - base, height: plain, background: color.marigoldTint, borderRadius: '14px 14px 0 0'}} />
            {height > plain && <div style={{position: 'absolute', left, width: bar, bottom: HEIGHT - base + plain, height: height - plain, background: color.marigold, borderRadius: '14px 14px 0 0'}} />}
            <div style={{position: 'absolute', left: slot * i, width: slot, textAlign: 'center', bottom: HEIGHT - base + height + 14, opacity: grown, ...label(54, 720)}}>{p.display}</div>
            <div style={{position: 'absolute', left: slot * i, width: slot, textAlign: 'center', top: base + 34, opacity: grown, ...label(44)}}>{p.label}</div>
          </div>
        );
      })}
      <svg width={WIDTH} height={HEIGHT} style={{position: 'absolute', inset: 0}}>
        <path d={`M0 ${base}H${WIDTH}`} stroke={color.ink} strokeWidth={6} strokeLinecap="round" />
        {lastShown > 0 && <path d={`M${slot * 0.5} ${levelY}H${slot * 0.5 + (WIDTH - slot * 0.5) * lastShown}`} stroke={color.ink} strokeWidth={4} strokeDasharray="4 14" strokeLinecap="round" />}
        {visual.points.map((p, i) => <circle key={p.id} cx={slot * (i + 0.5)} cy={base} r={13 * shown(p.id)} fill={color.ink} />)}
      </svg>
      {visual.growthLabel && (
        <div style={{position: 'absolute', left: 0, top: 0, display: 'flex', alignItems: 'center', gap: 16, opacity: lastShown, ...label(40)}}>
          <span style={{width: 34, height: 34, borderRadius: 8, background: color.marigold, marginTop: -6}} />{visual.growthLabel}
        </div>
      )}
    </div>
  );
}

export function Chart({visual}: {visual: VisualOf<'chart'>}) {
  const {frame, of} = useMotion();
  const label = useLabel();
  const plot = {left: 14, right: WIDTH - 60, top: 150, bottom: HEIGHT - 150};
  const max = Math.max(...visual.series.flatMap((s) => s.values));
  const last = visual.axis.length - 1;
  const x = (i: number) => plot.left + (i / last) * (plot.right - plot.left);
  const y = (v: number) => plot.bottom - (v / max) * (plot.bottom - plot.top);
  return (
    <div style={{position: 'relative', height: '100%'}}>
      <div style={{position: 'absolute', top: 0, left: 0, display: 'flex', gap: 48}}>
        {visual.series.map((s) => (
          <div key={s.id} style={{display: 'flex', alignItems: 'center', gap: 16, ...label(42)}}>
            <span style={{width: 46, height: 12, borderRadius: 6, background: toneStrong[s.tone], marginTop: -6}} />{s.label}
          </div>
        ))}
      </div>
      <svg width={WIDTH} height={HEIGHT} style={{position: 'absolute', inset: 0, overflow: 'visible'}}>
        {visual.axis.map((_, i) => <path key={i} d={`M${x(i)} ${plot.top}V${plot.bottom}`} stroke={color.rule} strokeWidth={3} />)}
        <path d={`M${plot.left} ${plot.bottom}H${plot.right}`} stroke={color.ink} strokeWidth={6} strokeLinecap="round" />
        {visual.series.map((s) => {
          const drawn = of(s.id, 'advance').reduce((n, e) => n + (e.toIndex! - n) * travel(frame, e.frame, e.frames), 0);
          const whole = Math.floor(drawn), rest = drawn - whole;
          const tip = rest ? {x: x(drawn), y: y(s.values[whole] + (s.values[whole + 1] - s.values[whole]) * rest)} : {x: x(whole), y: y(s.values[whole])};
          const points = [...s.values.slice(0, whole + 1).map((v, i) => `${x(i)},${y(v)}`), `${tip.x},${tip.y}`];
          return <g key={s.id}><polyline points={points.join(' ')} fill="none" stroke={toneStrong[s.tone]} strokeWidth={13} strokeLinecap="round" strokeLinejoin="round" /><circle cx={tip.x} cy={tip.y} r={18} fill={toneStrong[s.tone]} stroke={color.ground} strokeWidth={5} /></g>;
        })}
      </svg>
      {visual.axis.map((a, i) => <div key={i} style={{position: 'absolute', left: x(i), top: plot.bottom + 26, transform: `translateX(${i === 0 ? 0 : -50}%)`, whiteSpace: 'nowrap', ...label(38, 560)}}>{a}</div>)}
      {visual.series.flatMap((s, si) => s.marks.map((m) => {
        const [e] = of(s.id, 'advance').filter((a) => a.toIndex! >= m.index);
        const p = e ? settle(frame, e.frame + e.frames - 6, 12) : 0;
        // The higher line is labelled above itself and the lower one below, so they cannot collide.
        const above = visual.series.every((o, oi) => oi === si || o.values[m.index] <= s.values[m.index]);
        return <div key={`${s.id}${m.index}`} style={{position: 'absolute', left: x(m.index), top: y(s.values[m.index]) + (above ? -34 : 34), transform: `translate(${m.index === last ? '-78%' : above ? '-72%' : '-34%'}, ${above ? '-100%' : '0'})`, opacity: p, background: toneStrong[s.tone], color: s.tone === 'marigold' ? color.ink : color.paper, borderRadius: 14, padding: '12px 20px 7px', whiteSpace: 'nowrap', ...label(42, 700)}}>{m.display}</div>;
      }))}
      <div style={{position: 'absolute', left: 0, bottom: 0, ...label(34, 480), color: color.soft}}>{visual.basis}</div>
    </div>
  );
}

export function Takeaway({visual, title}: {visual: VisualOf<'takeaway'>; title: string}) {
  const {frame} = useMotion();
  const label = useLabel();
  const [before, after] = title.split(visual.emphasis);
  const p = settle(frame, 0, 18);
  return (
    <Centre gap={64}>
      <div style={{display: 'flex', gap: 28}}>
        {visual.icons.map((o) => <Appear key={o.id} id={o.id} ring={44}><div style={tile(184)}><Icon name={o.icon} tone={o.tone} size={134} /></div></Appear>)}
      </div>
      <div style={{fontSize: 104, fontWeight: 740, lineHeight: 1.02, letterSpacing: '-0.02em', opacity: p, transform: `translateY(${(1 - p) * 30}px)`, textWrap: 'balance'}}>
        {before}<span style={{color: color.teal}}>{visual.emphasis}</span>{after}
      </div>
      {visual.support && <Appear id={visual.support.id} ring={18} style={{...label(50, 500), color: color.soft, maxWidth: 820}}>{visual.support.text}</Appear>}
    </Centre>
  );
}
