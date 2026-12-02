/**
 * Approach scenario as served by the API
 * (apps/api/src/ifr-procedures/approaches/approach.types.ts is the source).
 *
 * Positions are nautical miles on a flat local plane whose origin is the
 * landing runway threshold, with x to magnetic east and y to magnetic north,
 * so every bearing measured on the plane is magnetic. Altitudes are feet MSL.
 */
import type { Criterion, Difficulty, Turbulence, Vec } from '../../holds/core/models';

export type { Criterion, Difficulty, Turbulence, Vec };

export type ApproachType = 'ILS' | 'LOC' | 'VOR' | 'NDB' | 'RNAV';
export type StartMode = 'vectors' | 'transition';
export type FixRole = 'IAF' | 'IF' | 'FAF' | 'MAP';

export interface ApproachFix extends Vec {
  ident: string;
  kind: 'waypoint' | 'vor' | 'ndb' | 'runway';
  role: FixRole | null;
}

export interface ApproachLeg {
  fix: ApproachFix;
  /** Ground path from the previous fix to this one. The first leg of a route may hold its fix only. */
  path: Vec[];
  /** Lowest altitude allowed until this fix is passed. */
  minAltFt: number | null;
  maxAltFt: number | null;
  arc: boolean;
}

export interface ApproachNavaid extends Vec {
  kind: 'LOC' | 'VOR' | 'NDB';
  ident: string;
  name: string;
  frequency: string;
  hasDme: boolean;
  /** Localizer only. */
  course?: number;
  halfWidthDeg?: number;
}

export interface ApproachProcedure {
  key: string;
  type: ApproachType;
  title: string;
  airport: { ident: string; name: string; elevationFt: number; lat: number; lon: number; magVarDeg: number };
  runway: { ident: string; elevationFt: number; bearing: number; lengthFt: number; widthFt: number; tchFt: number };
  finalCourse: number;
  glidepathDeg: number | null;
  navaid: ApproachNavaid | null;
  final: ApproachLeg[];
  transitions: { ident: string; legs: ApproachLeg[] }[];
  missed: string;
  chartUrl: string | null;
  chartName: string | null;
  cycle: string;
}

export interface ApproachWeather {
  windDir: number;
  windKt: number;
  turbulence: Turbulence;
  altimeterInHg: number;
  visibilitySm: number;
  /** Height of the overcast above the runway. */
  ceilingFt: number;
  tempC: number;
  report: string;
}

export interface ApproachMinimums {
  kind: 'DA' | 'MDA';
  altitudeFt: number;
  heightFt: number;
}

export interface ApproachScenario {
  id: string;
  createdAt: string;
  difficulty: Difficulty;
  callsign: string;
  procedure: ApproachProcedure;
  startMode: StartMode;
  transition: string | null;
  /** Legs to fly, in order, ending at the missed approach point. */
  route: ApproachLeg[];
  start: { x: number; y: number; heading: number; altitudeFt: number };
  approachSpeedKt: number;
  weather: ApproachWeather;
  /** Typical for the kind of approach; the FAA data does not carry the charted ones. */
  minimums: ApproachMinimums;
  timeNowZ: string;
  clearance: string;
}

export type ApproachPhase = 'initial' | 'final' | 'visual';
export const APPROACH_PHASES: ApproachPhase[] = ['initial', 'final', 'visual'];

/** How a flight ended. */
export type Outcome = 'landed' | 'missed' | 'unstable' | 'overflown' | 'terrain' | 'abandoned';

export const OUTCOME_TEXT: Record<Outcome, string> = {
  landed: 'Landed',
  missed: 'Missed approach',
  unstable: 'Runway in sight, but not in a position to land',
  overflown: 'Flew past the missed approach point without the runway in sight',
  terrain: 'Descended into the ground',
  abandoned: 'Ended early',
};

export interface ApproachResult {
  score: number;
  durationSec: number;
  outcome: Outcome;
  /** Minimums the pilot had set, feet MSL. */
  minimumsFt: number;
  criteria: Criterion[];
  /** Downsampled track: [xNm, yNm, altitudeFt, phaseIndex, distanceToGoNm]. */
  track: number[][];
}

export interface ApproachAttemptSummary {
  id: string;
  createdAt: string;
  score: number;
  durationSec: number;
  outcome: Outcome;
  scenarioId: string;
  difficulty: Difficulty;
  type: ApproachType;
  airport: string;
  title: string;
  startMode: StartMode;
  weatherReport: string;
}

export interface ApproachAttemptDetail {
  id: string;
  createdAt: string;
  score: number;
  durationSec: number;
  outcome: Outcome;
  minimumsFt: number;
  criteria: Criterion[];
  track: number[][];
  scenario: ApproachScenario;
}

export interface NavDataStatus {
  state: 'ready' | 'importing' | 'empty' | 'failed';
  cycle: string | null;
  effectiveDate: string | null;
  procedureCount: number;
  error: string | null;
}

export interface AirportMatch {
  ident: string;
  name: string;
  types: ApproachType[];
  count: number;
}

export interface ProcedureSummary {
  key: string;
  type: ApproachType;
  title: string;
  hasTransitions: boolean;
}
