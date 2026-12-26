import type {Scene, Visual} from '@video/contract';

export const PICTURES: Record<Visual['component'], string> = {
  hook: 'Opening title', diagram: 'Labelled diagram', flow: 'Process flow', steps: 'Step sequence',
  comparison: 'Comparison', timeline: 'Timeline', chart: 'Chart', takeaway: 'Takeaway',
};

function names(visual: Visual): Map<string, string> {
  switch (visual.component) {
    case 'hook': return new Map(visual.icons.map((o) => [o.id, o.label ?? `the ${o.icon} picture`]));
    case 'takeaway': return new Map([...visual.icons.map((o) => [o.id, `the ${o.icon} picture`] as const), ...(visual.support ? [[visual.support.id, visual.support.text] as const] : [])]);
    case 'flow': return new Map(visual.stages.map((o) => [o.id, o.label]));
    case 'steps': return new Map(visual.items.map((o) => [o.id, o.label]));
    case 'timeline': return new Map(visual.points.map((o) => [o.id, o.label]));
    case 'chart': return new Map(visual.series.map((o) => [o.id, o.label]));
    case 'comparison': return new Map([['left', visual.left.heading], ['right', visual.right.heading],
      ...visual.points.map((o) => [o.id, o.text] as const), ...visual.blocks.map((o) => [o.id, o.label] as const)]);
    case 'diagram': {
      const nodes = new Map(visual.nodes.map((o) => [o.id, o.label]));
      return new Map([...nodes, ...visual.links.map((l) => [l.id, `the arrow from ${nodes.get(l.from)} to ${nodes.get(l.to)}`] as const),
        ...(visual.note ? [[visual.note.id, visual.note.text] as const] : [])]);
    }
  }
}

/** Each movement in words, next to the narration it happens on. */
export function describeMovement(scene: Scene): {id: string; on: string; what: string}[] {
  const of = names(scene.visual);
  const link = (id: string) => scene.visual.component === 'diagram' ? scene.visual.links.find((l) => l.id === id) : undefined;
  return scene.events.map((event) => {
    const name = of.get(event.target) ?? event.target;
    let what: string;
    switch (event.action) {
      case 'reveal': what = `${name} appears`; break;
      case 'emphasize': what = `${name} is highlighted`; break;
      case 'block': what = `${name} is crossed out`; break;
      case 'advance': what = `the line for ${name} is drawn${scene.visual.component === 'chart' ? ` up to ${scene.visual.axis[event.toIndex!]}` : ''}`; break;
      case 'send': {
        const ends = link(event.target)!, [from, to] = event.reverse ? [ends.to, ends.from] : [ends.from, ends.to];
        what = `“${event.token!.text}” moves from ${of.get(from)} to ${of.get(to)}`;
      }
    }
    return {id: event.id, on: event.on, what};
  });
}
