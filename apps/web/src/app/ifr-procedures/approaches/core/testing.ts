import type { ApproachLeg, ApproachNavaid, ApproachProcedure, ApproachScenario, ApproachType, FixRole, Vec } from './models';

function leg(ident: string, at: Vec, role: FixRole | null, minAltFt: number | null, from?: Vec): ApproachLeg {
  return {
    fix: { ident, role, kind: role === 'MAP' ? 'runway' : 'waypoint', ...at },
    path: from ? [from, at] : [at],
    minAltFt,
    maxAltFt: null,
    arc: false,
  };
}

export interface ScenarioOverrides {
  type?: ApproachType;
  ceilingFt?: number;
  visibilitySm?: number;
  windKt?: number;
  windDir?: number;
  /** Adds a step-down fix two miles from the runway with this minimum altitude. */
  stepdownFt?: number;
}

/**
 * Runway 36 at the origin, 100 ft up, with a five-mile final from FINAL at
 * 1,700 ft. The aircraft starts on the extended centreline eight miles out.
 */
export function makeApproach(overrides: ScenarioOverrides = {}): ApproachScenario {
  const type = overrides.type ?? 'ILS';
  const precision = type === 'ILS' || type === 'RNAV';
  const intermediate = { x: 0, y: -10 };
  const faf = { x: 0, y: -5 };
  const step = { x: 0, y: -2 };
  const threshold = { x: 0, y: 0 };

  const final: ApproachLeg[] = [leg('INTER', intermediate, 'IF', 1700), leg('FINAL', faf, 'FAF', 1700, intermediate)];
  if (overrides.stepdownFt !== undefined) {
    final.push(leg('STEPP', step, null, overrides.stepdownFt, faf));
    final.push(leg('RW36', threshold, 'MAP', null, step));
  } else {
    final.push(leg('RW36', threshold, 'MAP', null, faf));
  }

  const navaids: Record<ApproachType, ApproachNavaid | null> = {
    ILS: { kind: 'LOC', ident: 'ITST', name: 'ITST localizer', frequency: '110.30', hasDme: false, course: 360, halfWidthDeg: 2.5, x: 0, y: 1.2 },
    LOC: { kind: 'LOC', ident: 'ITST', name: 'ITST localizer', frequency: '110.30', hasDme: false, course: 360, halfWidthDeg: 2.5, x: 0, y: 1.2 },
    VOR: { kind: 'VOR', ident: 'TST', name: 'Test', frequency: '113.00', hasDme: true, x: 0, y: 0.5 },
    NDB: { kind: 'NDB', ident: 'TS', name: 'Test', frequency: '350', hasDme: false, x: 0, y: 0.5 },
    RNAV: null,
  };

  const procedure: ApproachProcedure = {
    key: `KTST:${type}`,
    type,
    title: `${type} RWY 36`,
    airport: { ident: 'KTST', name: 'Test Field', elevationFt: 100, lat: 45, lon: -120, magVarDeg: 10 },
    runway: { ident: '36', elevationFt: 100, bearing: 360, lengthFt: 6000, widthFt: 150, tchFt: 50 },
    finalCourse: 360,
    glidepathDeg: precision ? 3 : null,
    navaid: navaids[type],
    final,
    transitions: [],
    missed: 'Climb to 3000, then direct INTER and hold.',
    chartUrl: null,
    chartName: null,
    cycle: 'test',
  };

  const route = final.slice(1).map((l) => ({ ...l, path: l.path.slice() }));
  route[0].path = [{ x: 0, y: -14 }, faf];

  return {
    id: 'test',
    createdAt: '2026-01-01T00:00:00Z',
    difficulty: 'easy',
    callsign: 'N123AB',
    procedure,
    startMode: 'vectors',
    transition: null,
    route,
    start: { x: 0, y: -8, heading: 360, altitudeFt: 1700 },
    approachSpeedKt: 90,
    weather: {
      windDir: overrides.windDir ?? 0,
      windKt: overrides.windKt ?? 0,
      turbulence: 'none',
      altimeterInHg: 29.92,
      visibilitySm: overrides.visibilitySm ?? 3,
      ceilingFt: overrides.ceilingFt ?? 800,
      tempC: 10,
      report: 'KTST 00000KT 3SM BR OVC008 10/09 A2992',
    },
    minimums: precision ? { kind: 'DA', altitudeFt: 300, heightFt: 200 } : { kind: 'MDA', altitudeFt: 500, heightFt: 400 },
    timeNowZ: '1200',
    clearance: 'N123AB, cleared approach.',
  };
}
