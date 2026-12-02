/**
 * Geometry helpers for the round gauges. Every gauge is drawn in a 200 x 200
 * box centred on (100, 100); angles are degrees clockwise from 12 o'clock.
 */
const DEG = Math.PI / 180;
export const C = 100;

export interface Point {
  x: number;
  y: number;
}

export interface Tick {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  major: boolean;
}

export interface DialLabel extends Point {
  text: string;
}

export function polar(angle: number, r: number): Point {
  const a = (angle - 90) * DEG;
  return { x: round(C + r * Math.cos(a)), y: round(C + r * Math.sin(a)) };
}

export function tick(angle: number, rOuter: number, length: number, major = false): Tick {
  const a = polar(angle, rOuter);
  const b = polar(angle, rOuter - length);
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, major };
}

export function label(angle: number, r: number, text: string): DialLabel {
  return { ...polar(angle, r), text };
}

/** SVG path for a clockwise arc from angle a1 to a2 at radius r. */
export function arc(a1: number, a2: number, r: number): string {
  const p1 = polar(a1, r);
  const p2 = polar(a2, r);
  const large = a2 - a1 > 180 ? 1 : 0;
  return `M ${p1.x} ${p1.y} A ${r} ${r} 0 ${large} 1 ${p2.x} ${p2.y}`;
}

export function round(n: number): number {
  return Math.round(n * 100) / 100;
}

export function range(start: number, end: number, step: number): number[] {
  const out: number[] = [];
  for (let v = start; v <= end + 1e-9; v += step) out.push(v);
  return out;
}
