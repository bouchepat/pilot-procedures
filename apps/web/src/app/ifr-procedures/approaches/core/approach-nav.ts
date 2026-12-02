import type { AircraftState } from '../../holds/core/flight-model';
import { DEG, FT_PER_NM, angleDiff, bearingTo, clamp, distance, norm360, vecFromBearing } from '../../holds/core/hold-math';
import type { NavFlag } from '../../instruments/hsi';
import type { ApproachFix, ApproachLeg, ApproachScenario, Vec } from './models';

/** Statute miles of visibility to nautical miles. */
const NM_PER_SM = 0.869;
/** Full-scale glidepath deviation, degrees either side. */
const GP_FULL_SCALE_DEG = 0.7;
/** GPS course width either side: terminal before the final approach fix, approach after it. */
const GPS_TERMINAL_NM = 1;
const GPS_APPROACH_NM = 0.3;
/** NDB tracking has no needle to score; this much off the final track counts as full scale. */
const NDB_FULL_SCALE_NM = 0.6;

export interface PathPosition {
  /** Distance right of the path. */
  crossTrackNm: number;
  /** Direction of the path abeam the aircraft. */
  track: number;
  /** Distance along the path still to run to its end. */
  remainingNm: number;
}

/** Where a position lies relative to a path of straight segments. */
export function positionOnPath(path: Vec[], p: Vec): PathPosition {
  let best: PathPosition | null = null;
  let bestOffset = Infinity;
  let after = 0;
  for (let i = path.length - 2; i >= 0; i--) {
    const a = path[i];
    const b = path[i + 1];
    const length = distance(a, b);
    if (length < 1e-6) continue;
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    const along = (p.x - a.x) * ux + (p.y - a.y) * uy;
    const cross = (p.x - a.x) * uy - (p.y - a.y) * ux;
    // The end segments run on past the path, so a position beyond either end is still on course.
    const first = i === 0;
    const last = i === path.length - 2;
    const clamped = clamp(along, first ? -Infinity : 0, last ? Infinity : length);
    const offset = Math.hypot(along - clamped, cross);
    if (offset < bestOffset - 1e-9) {
      bestOffset = offset;
      best = { crossTrackNm: cross, track: norm360(Math.atan2(ux, uy) / DEG), remainingNm: after + length - along };
    }
    after += length;
  }
  return best ?? { crossTrackNm: 0, track: 0, remainingNm: 0 };
}

export function pathLength(path: Vec[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += distance(path[i - 1], path[i]);
  return total;
}

/**
 * Path the aircraft is expected to follow to the fix of a leg. A route's
 * first leg has no previous fix, so it runs direct from the start position.
 */
export function legPath(s: ApproachScenario, index: number): Vec[] {
  const leg = s.route[index];
  return leg.path.length > 1 ? leg.path : [{ x: s.start.x, y: s.start.y }, { x: leg.fix.x, y: leg.fix.y }];
}

export function fafIndex(route: ApproachLeg[]): number {
  return route.findIndex((leg) => leg.fix.role === 'FAF');
}

/** Point on the runway where the glidepath meets the ground. */
export function glidepathOrigin(s: ApproachScenario): Vec | null {
  const { glidepathDeg, runway, finalCourse } = s.procedure;
  if (glidepathDeg === null) return null;
  return vecFromBearing(finalCourse, runway.tchFt / Math.tan(glidepathDeg * DEG) / FT_PER_NM);
}

/** Altitude of the glidepath at a distance from the threshold, or null without one. */
export function glidepathAltitude(s: ApproachScenario, distanceToThresholdNm: number): number | null {
  const { glidepathDeg, runway } = s.procedure;
  if (glidepathDeg === null) return null;
  return runway.elevationFt + runway.tchFt + distanceToThresholdNm * FT_PER_NM * Math.tan(glidepathDeg * DEG);
}

export interface ApproachNav {
  /** Course deviation shown on the HSI, -1 to 1: where the course lies. */
  cdi: number;
  flag: NavFlag;
  /** Glidepath for the HSI: -1 to 1, null for a flag, undefined when the approach has none. */
  glidepath: number | null | undefined;
  /** Bearing pointer: to the VOR or NDB, or to the active waypoint on an RNAV approach. */
  bearingPointer: number | null;
  /** DME to the navaid, when it has one. */
  dmeNm: number | null;
  dmeKt: number | null;
  activeFix: ApproachFix;
  bearingToFix: number;
  distanceToFixNm: number;
  /** Track of the active leg abeam the aircraft. */
  desiredTrack: number;
  /** Distance right of the active leg. */
  crossTrackNm: number;
  /** Distance to the missed approach point along the route. */
  distanceToGoNm: number;
  /** How far off the final approach course, as a fraction of full scale. Not limited to 1. */
  finalDeviation: number;
  /** Glidepath deviation in fractions of full scale, positive when the aircraft is high. Null without a glidepath. */
  glidepathDeviation: number | null;
}

/**
 * What the receivers show. `course` is the course set on the HSI, which
 * matters to a VOR only; `activeIndex` is the leg of the route being flown.
 */
export function computeApproachNav(ac: AircraftState, s: ApproachScenario, activeIndex: number, course: number): ApproachNav {
  const here = { x: ac.x, y: ac.y };
  const { procedure, route } = s;
  const navaid = procedure.navaid;
  const leg = route[activeIndex];
  const onPath = positionOnPath(legPath(s, activeIndex), here);
  let distanceToGoNm = onPath.remainingNm;
  for (let i = activeIndex + 1; i < route.length; i++) distanceToGoNm += pathLength(route[i].path);

  const faf = fafIndex(route);
  const finalPath = [route[faf].fix, route[route.length - 1].fix];
  const offFinal = positionOnPath(finalPath, here).crossTrackNm;

  let cdi = 0;
  let flag: NavFlag = 'OFF';
  let bearingPointer: number | null = null;
  let dmeNm: number | null = null;
  let dmeKt: number | null = null;
  let finalDeviation: number;

  if (navaid) {
    const ground = distance(here, navaid);
    const toNavaid = bearingTo(here, navaid);
    const heightNm = Math.max(0, ac.altFt - procedure.airport.elevationFt) / FT_PER_NM;
    if (navaid.hasDme) {
      dmeNm = Math.hypot(ground, heightNm);
      dmeKt = Math.abs(ac.gsKt * Math.cos(angleDiff(ac.track, toNavaid) * DEG)) * (ground / Math.max(dmeNm, 0.01));
    }

    if (navaid.kind === 'LOC') {
      // Angle of the antenna off the front course, as seen from the aircraft.
      const off = angleDiff(toNavaid, navaid.course!);
      if (Math.abs(off) < 35 && ground < 25) {
        flag = 'ON';
        cdi = clamp(off / navaid.halfWidthDeg!, -1, 1);
      }
      finalDeviation = Math.abs(off) / navaid.halfWidthDeg!;
    } else if (navaid.kind === 'VOR') {
      bearingPointer = toNavaid;
      const radial = norm360(toNavaid + 180);
      // Overhead the station the signal is unusable: the cone of confusion.
      if (ground >= heightNm * Math.tan(30 * DEG)) {
        const toDiff = angleDiff(toNavaid, course);
        if (Math.abs(toDiff) <= 90) {
          flag = 'TO';
          cdi = clamp(toDiff / 10, -1, 1);
        } else {
          flag = 'FROM';
          cdi = clamp(-angleDiff(radial, course) / 10, -1, 1);
        }
      }
      // Scored against the final course itself, whatever the pilot has set.
      const finalCourse = procedure.finalCourse;
      const inbound = Math.abs(angleDiff(toNavaid, finalCourse)) <= 90;
      finalDeviation = Math.abs(inbound ? angleDiff(toNavaid, finalCourse) : angleDiff(radial, finalCourse)) / 10;
    } else {
      bearingPointer = toNavaid;
      finalDeviation = Math.abs(offFinal) / NDB_FULL_SCALE_NM;
    }
  } else {
    // GPS: deviation is a distance, and tightens for the final segment.
    const fullScale = activeIndex > faf ? GPS_APPROACH_NM : GPS_TERMINAL_NM;
    flag = 'ON';
    cdi = clamp(-onPath.crossTrackNm / fullScale, -1, 1);
    bearingPointer = bearingTo(here, leg.fix);
    finalDeviation = Math.abs(offFinal) / GPS_APPROACH_NM;
  }

  let glidepath: number | null | undefined;
  let glidepathDeviation: number | null = null;
  const origin = glidepathOrigin(s);
  if (origin && procedure.glidepathDeg !== null) {
    const run = distance(here, origin);
    const ahead = Math.abs(angleDiff(bearingTo(here, origin), procedure.finalCourse)) < 35;
    const lateralOk = procedure.type === 'ILS' ? flag === 'ON' : true;
    if (ahead && lateralOk && run < 15 && run > 0.05) {
      const angle = Math.atan2(ac.altFt - procedure.runway.elevationFt, run * FT_PER_NM) / DEG;
      glidepathDeviation = (angle - procedure.glidepathDeg) / GP_FULL_SCALE_DEG;
      glidepath = clamp(-glidepathDeviation, -1, 1);
    } else {
      glidepath = null;
    }
  }

  return {
    cdi,
    flag,
    glidepath,
    bearingPointer,
    dmeNm,
    dmeKt,
    activeFix: leg.fix,
    bearingToFix: bearingTo(here, leg.fix),
    distanceToFixNm: distance(here, leg.fix),
    desiredTrack: onPath.track,
    crossTrackNm: onPath.crossTrackNm,
    distanceToGoNm,
    finalDeviation,
    glidepathDeviation,
  };
}

/** Whether the pilot can see the runway: below the overcast, within the visibility, and looking toward it. */
export function runwayInSight(ac: AircraftState, s: ApproachScenario): boolean {
  const { runway } = s.procedure;
  if (ac.altFt >= runway.elevationFt + s.weather.ceilingFt) return false;
  const here = { x: ac.x, y: ac.y };
  const threshold = { x: 0, y: 0 };
  const slant = Math.hypot(distance(here, threshold), (ac.altFt - runway.elevationFt) / FT_PER_NM);
  if (slant > s.weather.visibilitySm * NM_PER_SM) return false;
  return Math.abs(angleDiff(bearingTo(here, threshold), ac.heading)) < 75;
}

/**
 * Position relative to the landing threshold: `along` is the distance still
 * to run to it down the runway heading (negative once past it), `cross` the
 * distance right of the centreline.
 */
export function runwayFrame(ac: Vec, runwayBearing: number): { along: number; cross: number } {
  const s = Math.sin(runwayBearing * DEG);
  const c = Math.cos(runwayBearing * DEG);
  return { along: -(ac.x * s + ac.y * c), cross: ac.x * c - ac.y * s };
}
