import type {ReactNode} from 'react';
import type {IconName, Tone} from '../contract';
import {color, toneFill} from './theme';

/** One drawing system: 64-unit grid, 3-unit round strokes, one tinted area per icon. */
const drawings: Record<IconName, (tint: string) => ReactNode> = {
  phone: (t) => <><rect x="18" y="6" width="28" height="52" rx="6" fill={t} /><path d="M28 12h8M29 51h6" /></>,
  bank: (t) => <><path d="M8 25 32 9l24 16Z" fill={t} /><path d="M15 25v22M26.5 25v22M37.5 25v22M49 25v22M10 47h44M7 55h50" /></>,
  shop: (t) => <><path d="M13 30v25h38V30" /><path d="M12 10h40l5 14a6.3 6.3 0 0 1-12.5 0 6.3 6.3 0 0 1-12.5 0 6.3 6.3 0 0 1-12.5 0A6.3 6.3 0 0 1 7 24Z" fill={t} /><path d="M35 55V40h9v15M20 40h8v7h-8Z" /></>,
  hub: (t) => <><path d="M32 32 13 14M32 32l19-18M32 32 13 50M32 32l19 18" /><circle cx="32" cy="32" r="11" fill={t} />{[[13, 14], [51, 14], [13, 50], [51, 50]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="5.5" fill={color.paper} />)}</>,
  chai: (t) => <><path d="M19 31h26l-3 24H22Z" fill={t} stroke="none" /><path d="M17 22h30l-5 34H22Z" /><path d="M18.5 31h27M26 15c-3-4 3-5 0-9M37 15c-3-4 3-5 0-9" /></>,
  lock: (t) => <><rect x="13" y="28" width="38" height="28" rx="6" fill={t} /><path d="M21 28v-8a11 11 0 0 1 22 0v8M32 39v7" /></>,
  rupee: (t) => <><circle cx="32" cy="32" r="25" fill={t} /><path d="M23 19h18M23 27h18M23 19h6c11 0 11 16 0 16h-5l14 12" /></>,
  check: (t) => <><circle cx="32" cy="32" r="25" fill={t} /><path d="m21 33 8 8 15-17" /></>,
  card: (t) => <><rect x="6" y="14" width="52" height="36" rx="6" fill={t} /><path d="M6 25h52M14 40h12" /></>,
  sprout: (t) => <><path d="M32 56V30" /><path d="M32 34C16 36 9 26 9 14c14-1 23 6 23 20Z" fill={t} /><path d="M32 28c0-12 8-18 22-17 0 12-8 19-22 17ZM18 56h28" /></>,
  cooler: (t) => <><rect x="12" y="7" width="40" height="44" rx="5" fill={t} /><circle cx="32" cy="25" r="12" fill={color.paper} /><path d="M32 25c-1-6 5-8 7-5M32 25c6-1 7 5 4 7M32 25c1 6-5 8-7 5M32 25c-6 1-7-5-4-7M20 44h24M18 51v6M46 51v6" /></>,
  mango: (t) => <><path d="M36 15c14 1 21 13 17 25-4 11-17 18-29 14-9-3-14-10-12-16 2-5 7-5 11-10 4-6 6-13 13-13Z" fill={t} /><path d="M36 15c0-3 1-6 3-8M38 11c5-5 12-5 16-3-3 5-10 7-16 3ZM45 30c1 4 0 8-2 11" /></>,
  sun: (t) => <><circle cx="32" cy="32" r="12.5" fill={t} /><path d="M32 5v7M32 52v7M5 32h7M52 32h7M13 13l5 5M46 46l5 5M51 13l-5 5M18 46l-5 5" /></>,
  basket: (t) => <><path d="M8 27h48l-6 28H14Z" fill={t} /><path d="M17 27 27 9M47 27 37 9M24 36v11M32 36v11M40 36v11" /></>,
  question: (t) => <><circle cx="32" cy="32" r="25" fill={t} /><path d="M24 26c0-11 16-11 16-1 0 7-8 6-8 13M32 46v.500" /></>,
  dice: (t) => <><rect x="9" y="9" width="46" height="46" rx="9" fill={t} />{[[21, 21], [43, 21], [32, 32], [21, 43], [43, 43]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.5" fill={color.ink} />)}</>,
  swap: (t) => <><circle cx="32" cy="32" r="25" fill={t} /><path d="M18 26h27l-7-7M46 38H19l7 7" /></>,
  cause: (t) => <><circle cx="15" cy="32" r="10" fill={t} /><circle cx="49" cy="32" r="10" fill={color.paper} /><path d="M15 12c10-8 24-7 31 3M47 6v10H37" /></>,
  eye: (t) => <><path d="M5 32c13-21 41-21 54 0-13 21-41 21-54 0Z" fill={t} /><circle cx="32" cy="32" r="8.5" fill={color.paper} /><circle cx="32" cy="32" r="2.5" fill={color.ink} /></>,
  clock: (t) => <><circle cx="32" cy="32" r="25" fill={t} /><path d="M32 17v16l10 7" /></>,
  message: (t) => <><rect x="7" y="13" width="50" height="38" rx="6" fill={t} /><path d="m9 17 23 18 23-18" /></>,
  line: (t) => <><path d="M10 54 54 20v34Z" fill={t} stroke="none" /><path d="M10 8v46h46M10 54 54 20" /></>,
  curve: (t) => <><path d="M10 54c24-2 36-14 42-42v42Z" fill={t} stroke="none" /><path d="M10 8v46h46M10 54c24-2 36-14 42-42" /></>,
};

export function Icon({name, tone = 'plain', size}: {name: IconName; tone?: Tone; size: number}) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} fill="none" stroke={color.ink} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" style={{display: 'block', flex: 'none'}}>
      {drawings[name](toneFill[tone])}
    </svg>
  );
}
