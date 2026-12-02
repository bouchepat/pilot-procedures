import type { HoldEntry, HoldScenario, TurnDirection, Vec } from './models';

export const DEG = Math.PI / 180;
/** Feet in a nautical mile. */
export const FT_PER_NM = 6076.12;

export function norm360(deg: number): number {
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

/** Signed smallest angle a - b, in (-180, 180]. Positive means a is clockwise of b. */
export function angleDiff(a: number, b: number): number {
  const d = norm360(a - b);
  return d > 180 ? d - 360 : d;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function vecFromBearing(bearing: number, dist: number): Vec {
  return { x: dist * Math.sin(bearing * DEG), y: dist * Math.cos(bearing * DEG) };
}

export function add(a: Vec, b: Vec): Vec {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function distance(a: Vec, b: Vec): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function bearingTo(from: Vec, to: Vec): number {
  return norm360(Math.atan2(to.x - from.x, to.y - from.y) / DEG);
}

/** Three-digit bearing, with north written 360 the way it is spoken. */
export function bearing3(deg: number): string {
  const d = Math.round(norm360(deg)) % 360;
  return String(d === 0 ? 360 : d).padStart(3, '0');
}

/** Position of the holding fix. The navaid is the origin. */
export function fixPosition(s: HoldScenario): Vec {
  if (s.fix.kind === 'VOR_DME') return vecFromBearing(s.fix.radial!, s.fix.dmeNm!);
  return { x: 0, y: 0 };
}

export function outboundCourse(s: HoldScenario): number {
  return norm360(s.inboundCourse + 180);
}

/** +1 when the pattern lies right of the inbound course (right turns), -1 for left. */
export function sideSign(turns: TurnDirection): number {
  return turns === 'right' ? 1 : -1;
}

export function fixLabel(s: HoldScenario): string {
  const { kind, navaid } = s.fix;
  if (kind === 'VOR_DME') return `${navaid.ident} R-${bearing3(s.fix.radial!)}/D${s.fix.dmeNm}`;
  return `${navaid.ident} ${kind}`;
}

export interface EntryAnswer {
  entry: HoldEntry;
  /** Entries that also count as correct because the heading is within 5 degrees of a sector boundary. */
  acceptable: HoldEntry[];
}

/**
 * Entry sector from the AIM 70-degree rule, for an aircraft arriving at the
 * fix on the given heading.
 *
 * `rel` is how far the outbound course lies clockwise of the heading. For
 * right turns: 0..70 is teardrop, -110..0 parallel and the remaining 180
 * degrees direct. Left turns mirror it.
 */
export function entrySector(
  heading: number,
  inboundCourse: number,
  turns: TurnDirection,
  tolerance = 5,
): EntryAnswer {
  const rel = angleDiff(inboundCourse + 180, heading) * sideSign(turns);
  const classify = (r: number): HoldEntry => {
    // Fold onto (-180, 180] again after nudging by the tolerance.
    const a = angleDiff(r, 0);
    if (a >= 0 && a <= 70) return 'teardrop';
    if (a < 0 && a >= -110) return 'parallel';
    return 'direct';
  };
  const entry = classify(rel);
  const acceptable = new Set<HoldEntry>([entry, classify(rel - tolerance), classify(rel + tolerance)]);
  return { entry, acceptable: [...acceptable] };
}

/**
 * Position relative to the hold: `along` is the distance still to run to the
 * fix measured along the inbound course (negative once past the fix) and
 * `cross` is the distance right of the inbound course.
 */
export function holdFrame(pos: Vec, fix: Vec, inboundCourse: number): { along: number; cross: number } {
  const dx = pos.x - fix.x;
  const dy = pos.y - fix.y;
  const s = Math.sin(inboundCourse * DEG);
  const c = Math.cos(inboundCourse * DEG);
  return { along: -(dx * s + dy * c), cross: dx * c - dy * s };
}

/** Radius of a standard-rate (3 degrees per second) turn. */
export function standardRateRadiusNm(tasKt: number): number {
  return tasKt / (60 * Math.PI);
}

/** Bank angle that gives a standard-rate turn at the given true airspeed. */
export function standardRateBank(tasKt: number): number {
  return Math.atan((3 * tasKt) / 1091) / DEG;
}

export function legLengthNm(s: HoldScenario, tasKt: number): number {
  return s.leg.type === 'distance' ? s.leg.nm : (tasKt * s.leg.minutes) / 60;
}

/**
 * Still-air racetrack as a closed list of points, starting at the fix and
 * following the direction of flight.
 */
export function racetrackPoints(s: HoldScenario, tasKt: number): Vec[] {
  const fix = fixPosition(s);
  const sign = sideSign(s.turns);
  const r = standardRateRadiusNm(tasKt);
  const leg = legLengthNm(s, tasKt);
  const c = s.inboundCourse;
  const centre1 = add(fix, vecFromBearing(c + 90 * sign, r));
  const centre2 = add(centre1, vecFromBearing(c + 180, leg));
  const points: Vec[] = [];
  // In a turn the centre is abeam the aircraft, so the aircraft sits at
  // centre - r * unit(heading + 90 * sign).
  for (let t = 0; t <= 180; t += 10) {
    points.push(add(centre1, vecFromBearing(c + sign * t + 90 * sign + 180, r)));
  }
  for (let t = 0; t <= 180; t += 10) {
    points.push(add(centre2, vecFromBearing(c + 180 + sign * t + 90 * sign + 180, r)));
  }
  points.push(fix);
  return points;
}

/** Zulu clock HHMM plus elapsed seconds, as HH:MM:SS. */
export function zuluClock(startHhmm: string, elapsedSec: number): string {
  const start = Number(startHhmm.slice(0, 2)) * 3600 + Number(startHhmm.slice(2, 4)) * 60;
  const t = Math.floor(start + elapsedSec) % 86400;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
}

export function mmss(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
