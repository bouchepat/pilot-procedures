/**
 * Shape of a holding scenario. This is the contract with the web app
 * (apps/web/src/app/ifr-procedures/holds/models.ts mirrors it).
 *
 * Conventions: all bearings are magnetic degrees, distances are nautical
 * miles, and the navaid sits at the origin of the scenario's local plane.
 */
export type FixKind = 'VOR' | 'VOR_DME' | 'NDB';
export type TurnDirection = 'right' | 'left';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type Turbulence = 'none' | 'light' | 'moderate';
export type HoldEntry = 'direct' | 'teardrop' | 'parallel';

export interface Navaid {
  ident: string;
  name: string;
  /** MHz for a VOR, kHz for an NDB, already formatted for display. */
  frequency: string;
}

export interface HoldFix {
  kind: FixKind;
  navaid: Navaid;
  /** Radial the fix lies on. Only for VOR_DME fixes. */
  radial?: number;
  /** DME distance of the fix from the navaid. Only for VOR_DME fixes. */
  dmeNm?: number;
}

export interface HoldWeather {
  /** Direction the wind blows from. */
  windDir: number;
  windKt: number;
  turbulence: Turbulence;
  altimeterInHg: number;
  visibilitySm: number;
  ceilingFt: number;
  tempC: number;
  /** One-line report in METAR style, for display. */
  report: string;
}

export interface HoldScenario {
  difficulty: Difficulty;
  callsign: string;
  fix: HoldFix;
  /** Course flown toward the fix on the inbound leg. */
  inboundCourse: number;
  /** Eight-point compass side of the fix the pattern lies on. */
  holdSide: string;
  turns: TurnDirection;
  /** True when the clearance stated the turn direction out loud. */
  turnsStated: boolean;
  leg: { type: 'time'; minutes: number } | { type: 'distance'; nm: number };
  altitudeFt: number;
  holdSpeedKt: number;
  /** Zulu clock at the start of the exercise, as HHMM. */
  timeNowZ: string;
  /** Expect-further-clearance time, as HHMM. */
  efcZ: string;
  weather: HoldWeather;
  start: {
    /** Bearing from the holding fix to the aircraft. */
    bearingFromFix: number;
    distanceNm: number;
    heading: number;
  };
  /** Entry the start position was drawn from. The web app re-derives the real answer. */
  intendedEntry: HoldEntry;
  clearance: string;
}
