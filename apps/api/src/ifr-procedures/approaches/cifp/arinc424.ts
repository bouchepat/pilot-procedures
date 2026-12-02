/**
 * Readers for the ARINC 424-18 records the FAA publishes in its Coded
 * Instrument Flight Procedures (CIFP) file. Only the record types and fields
 * the approach trainer needs are read. Column numbers are the 1-based ones
 * used in the ARINC specification.
 */

/** Text in columns from..to, both included, trimmed. */
function col(line: string, from: number, to: number = from): string {
  return line.slice(from - 1, to).trim();
}

function num(text: string, divisor = 1): number | null {
  if (!/^[+-]?\d+$/.test(text)) return null;
  return Number(text) / divisor;
}

/** N48473370 is 48 degrees, 47 minutes, 33.70 seconds north. */
export function parseLatitude(text: string): number | null {
  const m = /^([NS])(\d{2})(\d{2})(\d{4})$/.exec(text);
  if (!m) return null;
  const deg = Number(m[2]) + Number(m[3]) / 60 + Number(m[4]) / 360000;
  return m[1] === 'S' ? -deg : deg;
}

export function parseLongitude(text: string): number | null {
  const m = /^([EW])(\d{3})(\d{2})(\d{4})$/.exec(text);
  if (!m) return null;
  const deg = Number(m[2]) + Number(m[3]) / 60 + Number(m[4]) / 360000;
  return m[1] === 'W' ? -deg : deg;
}

/** E0160 is 16.0 degrees east. East is positive. */
export function parseVariation(text: string): number {
  const m = /^([EWT])(\d{4})$/.exec(text);
  if (!m || m[1] === 'T') return 0;
  const deg = Number(m[2]) / 10;
  return m[1] === 'W' ? -deg : deg;
}

/** Altitude in feet from a five-character field such as 02000 or FL180. */
export function parseAltitude(text: string): number | null {
  if (/^FL\d{3}$/.test(text)) return Number(text.slice(2)) * 100;
  return num(text);
}

export interface LatLon {
  lat: number;
  lon: number;
}

export interface AirportRecord extends LatLon {
  kind: 'airport';
  ident: string;
  name: string;
  elevationFt: number;
  magVarDeg: number;
}

export interface RunwayRecord extends LatLon {
  kind: 'runway';
  airport: string;
  /** As coded, for example RW16 or RW34L. */
  ident: string;
  lengthFt: number;
  widthFt: number;
  bearing: number;
  elevationFt: number;
  tchFt: number;
}

export interface LocalizerRecord extends LatLon {
  kind: 'localizer';
  airport: string;
  ident: string;
  frequency: string;
  runway: string;
  bearing: number;
  widthDeg: number;
  glideSlopeDeg: number | null;
  tchFt: number | null;
}

export interface WaypointRecord extends LatLon {
  kind: 'waypoint';
  /** Airport for a terminal waypoint, empty for an enroute one. */
  airport: string;
  ident: string;
  icao: string;
}

export interface NavaidRecord extends LatLon {
  kind: 'vhf' | 'ndb';
  /** Airport for a terminal NDB, otherwise empty. */
  airport: string;
  ident: string;
  icao: string;
  name: string;
  frequency: string;
  /** VHF only: false for a DME or TACAN with no VOR. */
  hasVor: boolean;
  hasDme: boolean;
}

export interface ApproachLegRecord {
  kind: 'leg';
  airport: string;
  /** Procedure identifier, for example I16, R16-Y or VOR-A. */
  approach: string;
  /** A for a transition; otherwise the leg belongs to the final and missed approach. */
  routeType: string;
  transition: string;
  sequence: number;
  fixIdent: string;
  fixIcao: string;
  /** Section and subsection of the fix: PC, EA, D, DB, PN, PG or PA. */
  fixSection: string;
  /** Fourth character of the waypoint description: A, C or D IAF; B or I IF; F FAF; M MAP. */
  fixRole: string;
  turnDirection: string;
  pathTerminator: string;
  recommendedNavaid: string;
  recommendedIcao: string;
  recommendedSection: string;
  /** Magnetic course in degrees, or null. */
  course: number | null;
  altitudeDescription: string;
  altitude1: number | null;
  altitude2: number | null;
  /** Descent angle in degrees as a positive number, or null. */
  verticalAngle: number | null;
  centerFix: string;
  centerIcao: string;
  centerSection: string;
}

/** Continuation record that lists the RNAV levels of service, such as LPV. */
export interface ServiceLevelRecord {
  kind: 'service';
  airport: string;
  approach: string;
  lpv: boolean;
}

export type CifpRecord =
  | AirportRecord
  | RunwayRecord
  | LocalizerRecord
  | WaypointRecord
  | NavaidRecord
  | ApproachLegRecord
  | ServiceLevelRecord;

function position(line: string, latFrom: number, lonFrom: number): LatLon | null {
  const lat = parseLatitude(col(line, latFrom, latFrom + 8));
  const lon = parseLongitude(col(line, lonFrom, lonFrom + 9));
  return lat === null || lon === null ? null : { lat, lon };
}

function isPrimary(line: string, column: number): boolean {
  const c = line.charAt(column - 1);
  return c === '0' || c === '1';
}

/** 11300 becomes 113.00 for a VOR, 03650 becomes 365 for an NDB. */
function frequency(text: string, kind: 'vhf' | 'ndb'): string {
  const n = Number(text);
  if (!Number.isFinite(n) || text === '') return '';
  return kind === 'vhf' ? (n / 100).toFixed(2) : String(Math.round(n / 10));
}

function parseAirport(line: string): AirportRecord | null {
  if (!isPrimary(line, 22)) return null;
  const pos = position(line, 33, 42);
  if (!pos) return null;
  return {
    kind: 'airport',
    ident: col(line, 7, 10),
    name: col(line, 94, 123),
    elevationFt: num(col(line, 57, 61)) ?? 0,
    magVarDeg: parseVariation(col(line, 52, 56)),
    ...pos,
  };
}

function parseRunway(line: string): RunwayRecord | null {
  if (!isPrimary(line, 22)) return null;
  const pos = position(line, 33, 42);
  const bearing = num(col(line, 28, 31), 10);
  if (!pos || bearing === null) return null;
  return {
    kind: 'runway',
    airport: col(line, 7, 10),
    ident: col(line, 14, 18),
    lengthFt: num(col(line, 23, 27)) ?? 0,
    widthFt: num(col(line, 78, 80)) ?? 100,
    bearing,
    elevationFt: num(col(line, 67, 71)) ?? 0,
    tchFt: num(col(line, 76, 77)) ?? 50,
    ...pos,
  };
}

function parseLocalizer(line: string): LocalizerRecord | null {
  if (!isPrimary(line, 22)) return null;
  const pos = position(line, 33, 42);
  const bearing = num(col(line, 52, 55), 10);
  if (!pos || bearing === null) return null;
  return {
    kind: 'localizer',
    airport: col(line, 7, 10),
    ident: col(line, 14, 17),
    frequency: frequency(col(line, 23, 27), 'vhf'),
    runway: col(line, 28, 32),
    bearing,
    widthDeg: num(col(line, 84, 87), 100) ?? 5,
    glideSlopeDeg: num(col(line, 88, 90), 100),
    tchFt: num(col(line, 96, 97)),
    ...pos,
  };
}

function parseWaypoint(line: string, terminal: boolean): WaypointRecord | null {
  if (!isPrimary(line, 22)) return null;
  const pos = position(line, 33, 42);
  if (!pos) return null;
  return {
    kind: 'waypoint',
    airport: terminal ? col(line, 7, 10) : '',
    ident: col(line, 14, 18),
    icao: col(line, 20, 21),
    ...pos,
  };
}

function parseVhf(line: string): NavaidRecord | null {
  if (!isPrimary(line, 22)) return null;
  const vor = position(line, 33, 42);
  const dme = position(line, 56, 65);
  const pos = vor ?? dme;
  if (!pos) return null;
  return {
    kind: 'vhf',
    airport: '',
    ident: col(line, 14, 17),
    icao: col(line, 20, 21),
    name: col(line, 94, 123),
    frequency: frequency(col(line, 23, 27), 'vhf'),
    hasVor: vor !== null && line.charAt(27) === 'V',
    hasDme: dme !== null,
    ...pos,
  };
}

function parseNdb(line: string, terminal: boolean): NavaidRecord | null {
  if (!isPrimary(line, 22)) return null;
  const pos = position(line, 33, 42);
  if (!pos) return null;
  return {
    kind: 'ndb',
    airport: terminal ? col(line, 7, 10) : '',
    ident: col(line, 14, 17),
    icao: col(line, 20, 21),
    name: col(line, 94, 123),
    frequency: frequency(col(line, 23, 27), 'ndb'),
    hasVor: false,
    hasDme: false,
    ...pos,
  };
}

function parseLeg(line: string): ApproachLegRecord | ServiceLevelRecord | null {
  const airport = col(line, 7, 10);
  const approach = col(line, 14, 19);
  if (!isPrimary(line, 39)) {
    // The W continuation names the levels of service an RNAV approach offers.
    if (line.charAt(39) !== 'W') return null;
    return { kind: 'service', airport, approach, lpv: line.slice(40, 100).includes('LPV') };
  }
  const sequence = num(col(line, 27, 29));
  if (sequence === null) return null;
  const courseText = col(line, 71, 74);
  const angle = num(col(line, 103, 106), 100);
  return {
    kind: 'leg',
    airport,
    approach,
    routeType: line.charAt(19),
    transition: col(line, 21, 25),
    sequence,
    fixIdent: col(line, 30, 34),
    fixIcao: col(line, 35, 36),
    fixSection: col(line, 37, 38),
    fixRole: line.charAt(42).trim(),
    turnDirection: line.charAt(43).trim(),
    pathTerminator: col(line, 48, 49),
    recommendedNavaid: col(line, 51, 54),
    recommendedIcao: col(line, 55, 56),
    recommendedSection: col(line, 79, 80),
    // A trailing T marks a true course, which the trainer does not use.
    course: num(courseText, 10),
    altitudeDescription: line.charAt(82).trim(),
    altitude1: parseAltitude(col(line, 85, 89)),
    altitude2: parseAltitude(col(line, 90, 94)),
    verticalAngle: angle === null || angle === 0 ? null : Math.abs(angle),
    centerFix: col(line, 107, 111),
    centerIcao: col(line, 113, 114),
    centerSection: col(line, 115, 116),
  };
}

/** Reads one line of the file, or returns null for records the trainer ignores. */
export function parseRecord(line: string): CifpRecord | null {
  if (line.charAt(0) !== 'S' || line.length < 123) return null;
  const section = line.charAt(4);
  if (section === 'P') {
    // Terminal NDBs carry their subsection in column 6 like enroute records do.
    if (line.charAt(5) === 'N') return parseNdb(line, true);
    // The subsection of every other airport record sits in column 13.
    switch (line.charAt(12)) {
      case 'A':
        return parseAirport(line);
      case 'C':
        return parseWaypoint(line, true);
      case 'F':
        return parseLeg(line);
      case 'G':
        return parseRunway(line);
      case 'I':
        return parseLocalizer(line);
      default:
        return null;
    }
  }
  const subsection = line.charAt(5);
  if (section === 'D') {
    if (subsection === ' ') return parseVhf(line);
    if (subsection === 'B') return parseNdb(line, false);
    return null;
  }
  if (section === 'E' && subsection === 'A') return parseWaypoint(line, false);
  return null;
}

/** FAA volume number from the file header, for example 2612. */
export function parseCycle(text: string): string | null {
  const m = /^HDR04.*VOLUME (\d{4})/m.exec(text.slice(0, 2000));
  return m ? m[1] : null;
}
