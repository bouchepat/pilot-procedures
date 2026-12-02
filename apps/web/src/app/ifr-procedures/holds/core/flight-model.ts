import { DEG, FT_PER_NM, angleDiff, bearingTo, clamp, distance, norm360, standardRateBank } from './hold-math';
import type { NavFlag } from '../../instruments/hsi';
import type { HoldScenario, Turbulence, Vec } from './models';

export type { NavFlag };

/**
 * A deliberately simple light-single flight model: enough for the
 * instruments to behave believably while holding, not a simulator.
 */
export interface AircraftState {
  x: number;
  y: number;
  /** Altitude the altimeter shows when set to the local altimeter setting. */
  altFt: number;
  heading: number;
  bank: number;
  pitch: number;
  iasKt: number;
  tasKt: number;
  vsFpm: number;
  /** Degrees per second, positive to the right. */
  turnRate: number;
  gsKt: number;
  /** Ground track. */
  track: number;
  gustRoll: number;
  gustPitch: number;
}

export interface Controls {
  /** -1 rolls left, +1 rolls right. Ignored while heading mode is on. */
  roll: number;
  /** -1 lowers the nose, +1 raises it. Ignored while altitude hold is on. */
  pitch: number;
  /** 0..1 */
  throttle: number;
  headingMode: boolean;
  headingBug: number;
  altitudeHold: boolean;
  altitudeTarget: number;
  /** Altimeter setting dialled in by the pilot, inHg. */
  baro: number;
  /** Fastest climb or descent altitude hold will use to reach its target. 700 fpm if left out. */
  maxVsFpm?: number;
}

export interface Environment {
  windDir: number;
  windKt: number;
  turbulence: Turbulence;
  altimeterInHg: number;
}

const MAX_BANK = 50;
const ROLL_RATE = 14;
const PITCH_RATE = 4;

/** Level-flight indicated airspeed the throttle settles at. */
export function speedForThrottle(throttle: number): number {
  return 55 + 85 * throttle;
}

export function throttleForSpeed(iasKt: number): number {
  return clamp((iasKt - 55) / 85, 0, 1);
}

/** Pitch attitude that holds level flight at the given speed. */
function levelPitch(iasKt: number): number {
  return 2 + (100 - iasKt) * 0.08;
}

export function trueAirspeed(iasKt: number, altFt: number): number {
  return iasKt * (1 + (altFt / 1000) * 0.018);
}

/** What the altimeter shows with the pilot's setting: about 1,000 ft per inch of mercury. */
export function indicatedAltitude(altFt: number, baro: number, altimeterInHg: number): number {
  return altFt + (baro - altimeterInHg) * 1000;
}

/** An aircraft in level, unaccelerated flight at the given place. */
export function levelState(at: { x: number; y: number; altFt: number; heading: number }, iasKt: number): AircraftState {
  const tasKt = trueAirspeed(iasKt, at.altFt);
  return {
    ...at,
    bank: 0,
    pitch: levelPitch(iasKt),
    iasKt,
    tasKt,
    vsFpm: 0,
    turnRate: 0,
    gsKt: tasKt,
    track: at.heading,
    gustRoll: 0,
    gustPitch: 0,
  };
}

export function initialState(s: HoldScenario, fix: Vec, cruiseKt: number): AircraftState {
  const b = s.start.bearingFromFix * DEG;
  return levelState(
    {
      x: fix.x + s.start.distanceNm * Math.sin(b),
      y: fix.y + s.start.distanceNm * Math.cos(b),
      altFt: s.altitudeFt,
      heading: s.start.heading,
    },
    cruiseKt,
  );
}

/** Advances the aircraft by dt seconds. Returns a new state. */
export function stepAircraft(
  prev: AircraftState,
  controls: Controls,
  env: Environment,
  dt: number,
  rng: () => number = Math.random,
): AircraftState {
  const ac = { ...prev };

  // Turbulence as slowly wandering roll and pitch disturbances.
  const gustScale = env.turbulence === 'moderate' ? 1 : env.turbulence === 'light' ? 0.4 : 0;
  const relax = Math.exp(-dt / 1.5);
  ac.gustRoll = ac.gustRoll * relax + (rng() - 0.5) * 16 * gustScale * Math.sqrt(dt);
  ac.gustPitch = ac.gustPitch * relax + (rng() - 0.5) * 1.6 * gustScale * Math.sqrt(dt);

  // Roll.
  if (controls.headingMode) {
    const limit = Math.min(25, standardRateBank(ac.tasKt));
    const target = clamp(angleDiff(controls.headingBug, ac.heading) * 1.4, -limit, limit);
    const step = clamp(target - ac.bank, -8 * dt, 8 * dt);
    ac.bank += step + ac.gustRoll * dt * 0.5;
  } else {
    ac.bank += (controls.roll * ROLL_RATE + ac.gustRoll) * dt;
  }
  ac.bank = clamp(ac.bank, -MAX_BANK, MAX_BANK);

  // Pitch.
  const shown = indicatedAltitude(ac.altFt, controls.baro, env.altimeterInHg);
  if (controls.altitudeHold) {
    const limit = controls.maxVsFpm ?? 700;
    const targetVs = clamp((controls.altitudeTarget - shown) * 6, -limit, limit);
    const gamma = Math.asin(clamp(targetVs / (ac.tasKt * 101.27), -0.3, 0.3)) / DEG;
    const target = levelPitch(ac.iasKt) + gamma;
    ac.pitch += clamp(target - ac.pitch, -3 * dt, 3 * dt) + ac.gustPitch * dt * 0.5;
  } else {
    ac.pitch += (controls.pitch * PITCH_RATE + ac.gustPitch) * dt;
  }
  ac.pitch = clamp(ac.pitch, -15, 20);

  // Performance: flight path angle from attitude, speed from power and path.
  const gamma = ac.pitch - levelPitch(ac.iasKt);
  const bankDrag = (1 / Math.cos(ac.bank * DEG) - 1) * 20;
  const targetIas = speedForThrottle(controls.throttle) - gamma * 5 - bankDrag;
  ac.iasKt = clamp(ac.iasKt + ((targetIas - ac.iasKt) / 8) * dt, 45, 170);
  ac.tasKt = trueAirspeed(ac.iasKt, ac.altFt);
  ac.vsFpm = ac.tasKt * 101.27 * Math.sin(gamma * DEG);
  ac.altFt = Math.max(0, ac.altFt + (ac.vsFpm / 60) * dt);

  // Turn.
  ac.turnRate = (1091 * Math.tan(ac.bank * DEG)) / ac.tasKt;
  ac.heading = norm360(ac.heading + ac.turnRate * dt);

  // Ground velocity: air vector plus wind, which blows from windDir.
  const vx = ac.tasKt * Math.sin(ac.heading * DEG) - env.windKt * Math.sin(env.windDir * DEG);
  const vy = ac.tasKt * Math.cos(ac.heading * DEG) - env.windKt * Math.cos(env.windDir * DEG);
  ac.gsKt = Math.hypot(vx, vy);
  ac.track = norm360(Math.atan2(vx, vy) / DEG);
  ac.x += (vx * dt) / 3600;
  ac.y += (vy * dt) / 3600;

  return ac;
}

export interface NavData {
  /** Magnetic bearing from the aircraft to the navaid. */
  bearingToNavaid: number;
  /** Radial (or bearing from the NDB) the aircraft is on. */
  radial: number;
  /** DME slant range to the navaid. */
  dmeNm: number;
  /** Closure rate on the navaid as a DME would compute it. */
  dmeKt: number;
  /** Course deviation, -1 (full left) to +1 (full right): where the course lies. */
  cdi: number;
  flag: NavFlag;
  bearingToFix: number;
  distanceToFixNm: number;
}

/** What the navigation receivers show for the aircraft's position and the selected course. */
export function computeNav(ac: AircraftState, s: HoldScenario, fix: Vec, course: number): NavData {
  const here = { x: ac.x, y: ac.y };
  const origin = { x: 0, y: 0 };
  const ground = distance(here, origin);
  const bearingToNavaid = bearingTo(here, origin);
  const radial = norm360(bearingToNavaid + 180);
  const heightNm = ac.altFt / FT_PER_NM;
  const dmeNm = Math.hypot(ground, heightNm);
  const dmeKt = Math.abs(ac.gsKt * Math.cos(angleDiff(ac.track, bearingToNavaid) * DEG)) * (ground / Math.max(dmeNm, 0.01));

  let cdi = 0;
  let flag: NavFlag = 'OFF';
  // Overhead the station the signal is unusable: the cone of confusion.
  const inCone = ground < heightNm * Math.tan(30 * DEG);
  if (s.fix.kind !== 'NDB' && !inCone) {
    const toDiff = angleDiff(bearingToNavaid, course);
    if (Math.abs(toDiff) <= 90) {
      flag = 'TO';
      cdi = clamp(toDiff / 10, -1, 1);
    } else {
      flag = 'FROM';
      cdi = clamp(-angleDiff(radial, course) / 10, -1, 1);
    }
  }

  return {
    bearingToNavaid,
    radial,
    dmeNm,
    dmeKt,
    cdi,
    flag,
    bearingToFix: bearingTo(here, fix),
    distanceToFixNm: distance(here, fix),
  };
}
