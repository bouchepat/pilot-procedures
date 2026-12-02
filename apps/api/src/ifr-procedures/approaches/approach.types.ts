/**
 * Contract between the API and the web app for the approach trainer
 * (apps/web/src/app/ifr-procedures/approaches/core/models.ts mirrors it).
 *
 * Positions are nautical miles on a flat local plane whose origin is the
 * landing runway threshold, with x to magnetic east and y to magnetic north,
 * so every bearing measured on the plane is magnetic. Altitudes are feet MSL.
 */
export type ApproachType = 'ILS' | 'LOC' | 'VOR' | 'NDB' | 'RNAV';
export const APPROACH_TYPES: ApproachType[] = ['ILS', 'LOC', 'VOR', 'NDB', 'RNAV'];

export type Difficulty = 'easy' | 'medium' | 'hard';
export type Turbulence = 'none' | 'light' | 'moderate';
export type StartMode = 'vectors' | 'transition';
export type FixRole = 'IAF' | 'IF' | 'FAF' | 'MAP';

export interface Vec {
  x: number;
  y: number;
}

export interface ApproachFix extends Vec {
  ident: string;
  kind: 'waypoint' | 'vor' | 'ndb' | 'runway';
  role: FixRole | null;
}

export interface ApproachLeg {
  fix: ApproachFix;
  /**
   * Ground path from the previous fix to this one, both ends included. Arcs
   * are broken into short chords. The first leg of a route holds its fix only.
   */
  path: Vec[];
  /** Lowest altitude allowed until this fix is passed, if the procedure gives one. */
  minAltFt: number | null;
  maxAltFt: number | null;
  arc: boolean;
}

export interface ApproachNavaid extends Vec {
  kind: 'LOC' | 'VOR' | 'NDB';
  ident: string;
  name: string;
  /** MHz for a localizer or VOR, kHz for an NDB, formatted for display. */
  frequency: string;
  hasDme: boolean;
  /** Localizer only: magnetic front course and half the beam width in degrees. */
  course?: number;
  halfWidthDeg?: number;
}

export interface ApproachRunway {
  ident: string;
  elevationFt: number;
  /** Magnetic bearing of the runway. */
  bearing: number;
  lengthFt: number;
  widthFt: number;
  /** Height at which the glidepath crosses the threshold. */
  tchFt: number;
}

export interface ApproachProcedure {
  /** Airport and FAA procedure identifier, for example KBLI:I16. */
  key: string;
  type: ApproachType;
  title: string;
  airport: {
    ident: string;
    name: string;
    elevationFt: number;
    lat: number;
    lon: number;
    /** East is positive. */
    magVarDeg: number;
  };
  runway: ApproachRunway;
  /** Magnetic course of the final segment. */
  finalCourse: number;
  /** Glidepath angle when the approach has vertical guidance (ILS, or RNAV with LPV). */
  glidepathDeg: number | null;
  navaid: ApproachNavaid | null;
  /** Final segment, from its first fix to the missed approach point. */
  final: ApproachLeg[];
  transitions: { ident: string; legs: ApproachLeg[] }[];
  /** Missed approach in words, built from the coded legs. */
  missed: string;
  /** FAA chart for this procedure, when one was matched. */
  chartUrl: string | null;
  chartName: string | null;
  /** FAA data cycle the procedure came from, for example 2612. */
  cycle: string;
}

export interface ApproachWeather {
  windDir: number;
  windKt: number;
  turbulence: Turbulence;
  altimeterInHg: number;
  visibilitySm: number;
  /** Height of the overcast above the airport. */
  ceilingFt: number;
  tempC: number;
  report: string;
}

export interface ApproachMinimums {
  kind: 'DA' | 'MDA';
  altitudeFt: number;
  /** Height above the threshold. */
  heightFt: number;
}

export interface ApproachScenario {
  difficulty: Difficulty;
  callsign: string;
  procedure: ApproachProcedure;
  startMode: StartMode;
  /** Name of the transition flown, or null when vectored to final. */
  transition: string | null;
  /** Legs to fly, in order, ending at the missed approach point. */
  route: ApproachLeg[];
  start: { x: number; y: number; heading: number; altitudeFt: number };
  approachSpeedKt: number;
  weather: ApproachWeather;
  /**
   * The FAA data does not carry minimums, so these are typical values for the
   * kind of approach. The pilot can set the charted ones in the trainer.
   */
  minimums: ApproachMinimums;
  timeNowZ: string;
  clearance: string;
}
