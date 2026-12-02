import type {
  ApproachFix,
  ApproachLeg,
  ApproachNavaid,
  ApproachProcedure,
  ApproachType,
  FixRole,
  Vec,
} from '../approach.types.js';
import {
  type AirportRecord,
  type ApproachLegRecord,
  type LatLon,
  type LocalizerRecord,
  type NavaidRecord,
  type RunwayRecord,
  type WaypointRecord,
  parseCycle,
  parseRecord,
} from './arinc424.js';

const DEG = Math.PI / 180;

/** First letter of the FAA procedure identifier, by the kind of approach the trainer flies. */
const TYPE_BY_LETTER: Record<string, ApproachType> = {
  I: 'ILS',
  L: 'LOC',
  V: 'VOR',
  D: 'VOR',
  S: 'VOR',
  N: 'NDB',
  Q: 'NDB',
  R: 'RNAV',
};

const TITLE_BY_LETTER: Record<string, string> = {
  I: 'ILS',
  L: 'LOC',
  V: 'VOR',
  D: 'VOR/DME',
  S: 'VOR',
  N: 'NDB',
  Q: 'NDB/DME',
  R: 'RNAV (GPS)',
};

/** Legs the trainer can draw and fly before the missed approach point. */
const STRAIGHT_LEGS = new Set(['IF', 'TF', 'CF', 'DF']);
const ARC_LEGS = new Set(['AF', 'RF']);

export function norm360(deg: number): number {
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

function round(n: number, places = 3): number {
  const k = 10 ** places;
  return Math.round(n * k) / k;
}

export function bearing(from: Vec, to: Vec): number {
  return norm360(Math.atan2(to.x - from.x, to.y - from.y) / DEG);
}

export function distance(a: Vec, b: Vec): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Projects positions onto a flat plane in nautical miles around an origin,
 * turned so that the y axis points to magnetic north.
 */
export function projector(origin: LatLon, magVarDeg: number): (p: LatLon) => Vec {
  const cosLat = Math.cos(origin.lat * DEG);
  const sin = Math.sin(magVarDeg * DEG);
  const cos = Math.cos(magVarDeg * DEG);
  return (p) => {
    const east = (p.lon - origin.lon) * 60 * cosLat;
    const north = (p.lat - origin.lat) * 60;
    // A true bearing t becomes the magnetic bearing t - variation.
    return { x: round(east * cos - north * sin), y: round(north * cos + east * sin) };
  };
}

/** Chords of an arc around a centre, from one point to another, turning the given way. */
export function arcPath(centre: Vec, from: Vec, to: Vec, turn: 'L' | 'R'): Vec[] {
  const dir = turn === 'R' ? 1 : -1;
  const start = bearing(centre, from);
  const sweep = norm360((bearing(centre, to) - start) * dir);
  const r0 = distance(centre, from);
  const r1 = distance(centre, to);
  const steps = Math.max(1, Math.ceil(sweep / 5));
  const points: Vec[] = [from];
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    const b = (start + dir * sweep * f) * DEG;
    const r = r0 + (r1 - r0) * f;
    points.push({ x: round(centre.x + r * Math.sin(b)), y: round(centre.y + r * Math.cos(b)) });
  }
  points.push(to);
  return points;
}

interface NavData {
  airports: Map<string, AirportRecord>;
  runways: Map<string, RunwayRecord>;
  localizers: Map<string, LocalizerRecord>;
  /** Waypoints and navaids by the section-qualified key a procedure leg uses. */
  fixes: Map<string, WaypointRecord | NavaidRecord | RunwayRecord>;
  legs: Map<string, ApproachLegRecord[]>;
  lpv: Set<string>;
}

function fixKey(section: string, airport: string, icao: string, ident: string): string {
  // Terminal records belong to an airport; enroute ones are unique within an ICAO region.
  return section.startsWith('P') ? `${section}|${airport}|${ident}` : `${section}|${icao}|${ident}`;
}

function readNavData(text: string): NavData {
  const data: NavData = {
    airports: new Map(),
    runways: new Map(),
    localizers: new Map(),
    fixes: new Map(),
    legs: new Map(),
    lpv: new Set(),
  };
  let start = 0;
  while (start < text.length) {
    let end = text.indexOf('\n', start);
    if (end < 0) end = text.length;
    const record = parseRecord(text.slice(start, end));
    start = end + 1;
    if (!record) continue;
    switch (record.kind) {
      case 'airport':
        data.airports.set(record.ident, record);
        break;
      case 'runway':
        data.runways.set(`${record.airport}|${record.ident}`, record);
        data.fixes.set(fixKey('PG', record.airport, '', record.ident), record);
        break;
      case 'localizer':
        data.localizers.set(`${record.airport}|${record.ident}`, record);
        break;
      case 'waypoint':
        data.fixes.set(fixKey(record.airport ? 'PC' : 'EA', record.airport, record.icao, record.ident), record);
        break;
      case 'vhf':
        data.fixes.set(fixKey('D', '', record.icao, record.ident), record);
        break;
      case 'ndb':
        data.fixes.set(fixKey(record.airport ? 'PN' : 'DB', record.airport, record.icao, record.ident), record);
        break;
      case 'leg': {
        const key = `${record.airport}|${record.approach}`;
        const list = data.legs.get(key);
        if (list) list.push(record);
        else data.legs.set(key, [record]);
        break;
      }
      case 'service':
        if (record.lpv) data.lpv.add(`${record.airport}|${record.approach}`);
        break;
    }
  }
  return data;
}

const ROLES: Record<string, FixRole> = { A: 'IAF', C: 'IAF', D: 'IAF', B: 'IF', I: 'IF', F: 'FAF', M: 'MAP' };

/** Builds the trainer's view of one procedure from its coded legs. */
class Builder {
  private readonly project: (p: LatLon) => Vec;

  constructor(
    private readonly data: NavData,
    private readonly airport: AirportRecord,
    runway: RunwayRecord,
  ) {
    this.project = projector(runway, airport.magVarDeg);
  }

  private lookup(section: string, icao: string, ident: string) {
    return this.data.fixes.get(fixKey(section, this.airport.ident, icao, ident)) ?? null;
  }

  place(p: LatLon): Vec {
    return this.project(p);
  }

  fix(leg: ApproachLegRecord): ApproachFix | null {
    const found = this.lookup(leg.fixSection, leg.fixIcao, leg.fixIdent);
    if (!found) return null;
    const kind = found.kind === 'vhf' ? 'vor' : found.kind;
    return {
      ident: leg.fixIdent,
      kind,
      role: ROLES[leg.fixRole] ?? null,
      ...this.project(found),
    };
  }

  /** Turns coded legs into drawable ones, or returns null if any cannot be flown here. */
  legs(records: ApproachLegRecord[]): ApproachLeg[] | null {
    const out: ApproachLeg[] = [];
    for (const record of records) {
      const isArc = ARC_LEGS.has(record.pathTerminator);
      if (!isArc && !STRAIGHT_LEGS.has(record.pathTerminator)) return null;
      const fix = this.fix(record);
      if (!fix) return null;
      const previous = out[out.length - 1]?.fix;
      let path: Vec[] = previous ? [point(previous), point(fix)] : [point(fix)];
      if (isArc) {
        if (!previous || (record.turnDirection !== 'L' && record.turnDirection !== 'R')) return null;
        const centre =
          record.pathTerminator === 'AF'
            ? this.lookup(record.recommendedSection, record.recommendedIcao, record.recommendedNavaid)
            : this.lookup(record.centerSection, record.centerIcao, record.centerFix);
        if (!centre) return null;
        path = arcPath(this.project(centre), point(previous), point(fix), record.turnDirection);
      }
      out.push({ fix, path, arc: isArc, ...altitudeLimits(record) });
    }
    return out;
  }
}

function point(v: Vec): Vec {
  return { x: v.x, y: v.y };
}

function altitudeLimits(record: ApproachLegRecord): { minAltFt: number | null; maxAltFt: number | null } {
  const { altitudeDescription: d, altitude1: a1, altitude2: a2 } = record;
  // The altitude coded at the missed approach point is the threshold crossing height, not a limit.
  if (record.fixRole === 'M' || a1 === null) return { minAltFt: null, maxAltFt: null };
  if (d === '-') return { minAltFt: null, maxAltFt: a1 };
  if (d === 'B') return { minAltFt: a2 ?? a1, maxAltFt: a1 };
  if (d === '' || d === '@') return { minAltFt: a1, maxAltFt: null };
  return { minAltFt: a1, maxAltFt: null };
}

/** Missed approach in words, from the legs coded after the missed approach point. */
export function describeMissed(records: ApproachLegRecord[]): string {
  const steps: string[] = [];
  for (const r of records) {
    const alt = r.altitude1 === null ? '' : ` ${r.altitude1}`;
    const turn = r.turnDirection === 'L' ? 'left ' : r.turnDirection === 'R' ? 'right ' : '';
    switch (r.pathTerminator) {
      case 'CA':
      case 'VA':
      case 'FA':
        steps.push(alt ? `climb to${alt}` : 'climb');
        break;
      case 'DF':
      case 'TF':
      case 'CF':
        steps.push(`${turn ? `turn ${turn}` : ''}direct ${r.fixIdent}${alt ? `, climbing to${alt}` : ''}`);
        break;
      case 'VI':
      case 'CI':
      case 'VM':
      case 'VD':
      case 'CD':
      case 'VR':
        if (r.course !== null) steps.push(`${turn ? `turn ${turn}to ` : ''}heading ${String(Math.round(r.course)).padStart(3, '0')}`);
        break;
      case 'HM':
      case 'HA':
      case 'HF':
        steps.push(`hold at ${r.fixIdent}`);
        break;
    }
  }
  if (!steps.length) return 'Fly the missed approach as charted.';
  const text = steps.join(', then ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

function buildNavaid(
  type: ApproachType,
  builder: Builder,
  data: NavData,
  airport: string,
  finalRecords: ApproachLegRecord[],
  faf: ApproachFix,
): ApproachNavaid | null {
  const withNavaid = finalRecords.find((r) => r.fixRole === 'F' && r.recommendedNavaid) ?? finalRecords.find((r) => r.recommendedNavaid);
  if (!withNavaid) return null;
  const ident = withNavaid.recommendedNavaid;

  if (type === 'ILS' || type === 'LOC') {
    const loc = data.localizers.get(`${airport}|${ident}`);
    if (!loc) return null;
    const at = builder.place(loc);
    return {
      kind: 'LOC',
      ident,
      name: `${ident} localizer`,
      frequency: loc.frequency,
      hasDme: false,
      // The final approach fix lies on the centreline, so this is the course as flown on the plane.
      course: round(bearing(faf, at), 1),
      halfWidthDeg: Math.min(3, Math.max(1.5, loc.widthDeg / 2)),
      ...at,
    };
  }

  const sections = type === 'VOR' ? ['D'] : ['DB', 'PN'];
  for (const section of sections) {
    const found = data.fixes.get(fixKey(section, airport, withNavaid.recommendedIcao, ident));
    if (!found || (found.kind !== 'vhf' && found.kind !== 'ndb')) continue;
    if (type === 'VOR' && !found.hasVor) continue;
    return {
      kind: type === 'VOR' ? 'VOR' : 'NDB',
      ident,
      name: titleCase(found.name),
      frequency: found.frequency,
      hasDme: found.hasDme,
      ...builder.place(found),
    };
  }
  return null;
}

function titleCase(text: string): string {
  return text.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/** I16, R16-Y, L34LZ and the like: type letter, runway, optional variant letter. */
const IDENT = /^([A-Z])(\d\d)([LRC]?)-?([A-Z]?)$/;

function buildProcedure(data: NavData, key: string, records: ApproachLegRecord[], cycle: string): ApproachProcedure | null {
  const [airportIdent, approachIdent] = key.split('|');
  const m = IDENT.exec(approachIdent);
  const type = m ? TYPE_BY_LETTER[m[1]] : undefined;
  if (!m || !type) return null;
  const airport = data.airports.get(airportIdent);
  const runwayName = `${m[2]}${m[3]}`;
  const runway = data.runways.get(`${airportIdent}|RW${runwayName}`);
  if (!airport || !runway) return null;

  records.sort((a, b) => a.sequence - b.sequence);
  const finalAndMissed = records.filter((r) => r.routeType !== 'A');
  const mapIndex = finalAndMissed.findIndex((r) => r.fixRole === 'M' && r.fixIdent);
  if (mapIndex < 1) return null;
  const finalRecords = finalAndMissed.slice(0, mapIndex + 1);

  const builder = new Builder(data, airport, runway);
  const final = builder.legs(finalRecords);
  if (!final) return null;
  const fafIndex = final.findIndex((leg) => leg.fix.role === 'FAF');
  if (fafIndex < 0 || fafIndex === final.length - 1) return null;
  const faf = final[fafIndex].fix;
  const map = final[final.length - 1].fix;
  // A final segment shorter than this is not worth practising, and is usually a coding quirk.
  if (distance(faf, map) < 1.5) return null;

  const navaid = type === 'RNAV' ? null : buildNavaid(type, builder, data, airportIdent, finalRecords, faf);
  if (type !== 'RNAV' && !navaid) return null;

  const transitions: ApproachProcedure['transitions'] = [];
  const names = [...new Set(records.filter((r) => r.routeType === 'A').map((r) => r.transition))];
  for (const name of names) {
    const legs = builder.legs(records.filter((r) => r.routeType === 'A' && r.transition === name));
    // A transition must be at least two fixes and end on a fix of the final segment.
    if (!legs || legs.length < 2) continue;
    const last = legs[legs.length - 1].fix.ident;
    const joins = final.findIndex((leg) => leg.fix.ident === last);
    if (joins < 0 || joins > fafIndex) continue;
    transitions.push({ ident: name, legs });
  }

  const mapRecord = finalRecords[finalRecords.length - 1];
  let glidepathDeg: number | null = null;
  if (type === 'ILS') {
    const loc = data.localizers.get(`${airportIdent}|${navaid!.ident}`);
    glidepathDeg = loc?.glideSlopeDeg ?? mapRecord.verticalAngle ?? 3;
  } else if (type === 'RNAV' && data.lpv.has(key)) {
    glidepathDeg = mapRecord.verticalAngle;
  }

  const variant = m[4] ? ` ${m[4]}` : '';
  return {
    key: `${airportIdent}:${approachIdent}`,
    type,
    title: `${TITLE_BY_LETTER[m[1]]}${variant} RWY ${runwayName}`,
    airport: {
      ident: airport.ident,
      name: titleCase(airport.name),
      elevationFt: airport.elevationFt,
      lat: round(airport.lat, 5),
      lon: round(airport.lon, 5),
      magVarDeg: airport.magVarDeg,
    },
    runway: {
      ident: runwayName,
      elevationFt: runway.elevationFt,
      bearing: runway.bearing,
      lengthFt: runway.lengthFt,
      widthFt: runway.widthFt || 100,
      tchFt: runway.tchFt || 50,
    },
    finalCourse: round(navaid?.course ?? bearing(faf, map), 1),
    glidepathDeg,
    navaid,
    final,
    transitions,
    missed: describeMissed(finalAndMissed.slice(mapIndex + 1)),
    chartUrl: null,
    chartName: null,
    cycle,
  };
}

export interface BuildResult {
  cycle: string;
  procedures: ApproachProcedure[];
}

/** Reads a whole CIFP file and returns every approach the trainer can fly. */
export function buildProcedures(text: string): BuildResult {
  const cycle = parseCycle(text) ?? 'unknown';
  const data = readNavData(text);
  const procedures: ApproachProcedure[] = [];
  for (const [key, records] of data.legs) {
    const procedure = buildProcedure(data, key, records, cycle);
    if (procedure) procedures.push(procedure);
  }
  return { cycle, procedures };
}
