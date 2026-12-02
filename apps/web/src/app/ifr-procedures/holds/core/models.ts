/**
 * Holding scenario as served by the API
 * (apps/api/src/ifr-procedures/holds/hold-scenario.types.ts is the source).
 *
 * All bearings are magnetic degrees and distances nautical miles. The navaid
 * sits at the origin of a flat local plane with x east and y north.
 */
export type FixKind = 'VOR' | 'VOR_DME' | 'NDB';
export type TurnDirection = 'right' | 'left';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type Turbulence = 'none' | 'light' | 'moderate';
export type HoldEntry = 'direct' | 'teardrop' | 'parallel';

export interface Navaid {
  ident: string;
  name: string;
  frequency: string;
}

export interface HoldFix {
  kind: FixKind;
  navaid: Navaid;
  radial?: number;
  dmeNm?: number;
}

export interface HoldWeather {
  windDir: number;
  windKt: number;
  turbulence: Turbulence;
  altimeterInHg: number;
  visibilitySm: number;
  ceilingFt: number;
  tempC: number;
  report: string;
}

export interface HoldScenario {
  id: string;
  createdAt: string;
  difficulty: Difficulty;
  callsign: string;
  fix: HoldFix;
  inboundCourse: number;
  holdSide: string;
  turns: TurnDirection;
  turnsStated: boolean;
  leg: { type: 'time'; minutes: number } | { type: 'distance'; nm: number };
  altitudeFt: number;
  holdSpeedKt: number;
  timeNowZ: string;
  efcZ: string;
  weather: HoldWeather;
  start: { bearingFromFix: number; distanceNm: number; heading: number };
  intendedEntry: HoldEntry;
  clearance: string;
}

export interface Vec {
  x: number;
  y: number;
}

export type HoldPhase =
  | 'approach'
  | 'entry'
  | 'inbound'
  | 'outboundTurn'
  | 'outbound'
  | 'inboundTurn';

export const PHASES: HoldPhase[] = [
  'approach',
  'entry',
  'inbound',
  'outboundTurn',
  'outbound',
  'inboundTurn',
];

export interface Criterion {
  key: string;
  label: string;
  points: number;
  maxPoints: number;
  detail: string;
}

export interface LapRecord {
  /** Seconds flown wings level inbound to the fix, if the leg was established. */
  inboundSec: number | null;
  /** Seconds from abeam the fix (or wings level, if later) to the inbound turn. */
  outboundSec: number | null;
  /** Distance from the fix when the inbound turn began. */
  outboundEndNm: number | null;
  /** Mean distance off the inbound course over the last 30 s before the fix. */
  meanCrossTrackNm: number | null;
  /** How far from the fix the aircraft passed. */
  fixMissNm: number;
}

export interface HoldResult {
  score: number;
  durationSec: number;
  lapsCompleted: number;
  entryAnswered: HoldEntry | null;
  entryRecommended: HoldEntry;
  entryFlown: HoldEntry | null;
  criteria: Criterion[];
  laps: LapRecord[];
  /** Downsampled track: [xNm, yNm, altitudeFt, phaseIndex]. */
  track: number[][];
}

export interface AttemptSummary {
  id: string;
  createdAt: string;
  score: number;
  durationSec: number;
  lapsCompleted: number;
  entryAnswered: HoldEntry | null;
  entryRecommended: HoldEntry;
  entryFlown: HoldEntry | null;
  scenarioId: string;
  difficulty: Difficulty;
  fixKind: FixKind;
  clearance: string;
  windDir: number;
  windKt: number;
}

export interface AttemptDetail {
  id: string;
  createdAt: string;
  score: number;
  durationSec: number;
  lapsCompleted: number;
  entryAnswered: HoldEntry | null;
  entryRecommended: HoldEntry;
  entryFlown: HoldEntry | null;
  criteria: Criterion[];
  track: number[][];
  scenario: HoldScenario;
}
