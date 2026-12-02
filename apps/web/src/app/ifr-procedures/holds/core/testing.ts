import type { HoldScenario } from './models';

/** A plain VOR hold in still air, for tests. Override what the test cares about. */
export function makeScenario(overrides: Partial<HoldScenario> = {}): HoldScenario {
  const base: HoldScenario = {
    id: '00000000-0000-4000-8000-000000000000',
    createdAt: '2026-01-01T00:00:00.000Z',
    difficulty: 'easy',
    callsign: 'C-GTST',
    fix: { kind: 'VOR', navaid: { ident: 'TST', name: 'Test', frequency: '113.00' } },
    inboundCourse: 360,
    holdSide: 'south',
    turns: 'right',
    turnsStated: true,
    leg: { type: 'time', minutes: 1 },
    altitudeFt: 5000,
    holdSpeedKt: 100,
    timeNowZ: '1200',
    efcZ: '1230',
    weather: {
      windDir: 0,
      windKt: 0,
      turbulence: 'none',
      altimeterInHg: 29.92,
      visibilitySm: 1,
      ceilingFt: 500,
      tempC: 10,
      report: '00000KT 1SM BR OVC005 10/09 A2992',
    },
    start: { bearingFromFix: 180, distanceNm: 4, heading: 360 },
    intendedEntry: 'direct',
    clearance: 'Test clearance',
  };
  return { ...base, ...overrides };
}
