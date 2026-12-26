import {Easing, interpolate} from 'remotion';
import type {Tone} from '../contract';

export const color = {
  ground: '#EDF1EF', paper: '#FFFFFF', ink: '#13211F', soft: '#5B6C68', rule: '#C6D1CD',
  teal: '#0B7A6F', tealTint: '#C4E3DD', marigold: '#F0A11B', marigoldTint: '#FBDFA6', stop: '#B8323F',
};
export const toneFill: Record<Tone, string> = {teal: color.tealTint, marigold: color.marigoldTint, plain: '#E3E9E7'};
export const toneStrong: Record<Tone, string> = {teal: color.teal, marigold: color.marigold, plain: color.ink};
export const font = '"Anek Latin Variable", sans-serif';

/**
 * The 1080 × 1920 layout. The top 220 px and bottom 380 px stay free of content
 * because the Reels interface covers them. Check these on real phones.
 */
export const layout = {
  left: 80, right: 1000, titleTop: 236, titleHeight: 170,
  visualTop: 440, visualBottom: 1290, captionTop: 1330, captionHeight: 170, noteTop: 1518,
};

const ease = Easing.bezier(0.22, 0.8, 0.24, 1);
export const settle = (frame: number, from: number, frames: number) =>
  interpolate(frame, [from, from + Math.max(1, frames)], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease});
export const travel = (frame: number, from: number, frames: number) =>
  interpolate(frame, [from, from + Math.max(1, frames)], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic)});
