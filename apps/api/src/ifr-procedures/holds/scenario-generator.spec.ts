import { bearing3, compassPoint, generateHoldScenario, norm360 } from './scenario-generator.js';
import type { HoldEntry, TurnDirection } from './hold-scenario.types.js';

/** Small deterministic generator so failures are reproducible. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Independent statement of the AIM 70-degree rule, used to check the generator. */
function entryFor(heading: number, inboundCourse: number, turns: TurnDirection): HoldEntry {
  let rel = norm360(inboundCourse + 180 - heading);
  if (rel > 180) rel -= 360;
  if (turns === 'left') rel = -rel;
  if (rel >= 0 && rel <= 70) return 'teardrop';
  if (rel < 0 && rel >= -110) return 'parallel';
  return 'direct';
}

describe('generateHoldScenario', () => {
  it('starts the aircraft in the sector it intended, for many random scenarios', () => {
    const rng = seeded(42);
    for (let i = 0; i < 500; i++) {
      const s = generateHoldScenario({}, rng);
      expect(entryFor(s.start.heading, s.inboundCourse, s.turns)).toBe(s.intendedEntry);
      expect(s.start.bearingFromFix).toBe(norm360(s.start.heading + 180));
    }
  });

  it('always states left turns and keeps values in a flyable range', () => {
    const rng = seeded(7);
    for (let i = 0; i < 300; i++) {
      const s = generateHoldScenario({}, rng);
      if (s.turns === 'left') {
        expect(s.turnsStated).toBe(true);
        expect(s.clearance).toContain('left turns');
      }
      expect(s.altitudeFt).toBeGreaterThanOrEqual(3000);
      expect(s.altitudeFt).toBeLessThanOrEqual(9000);
      expect(s.weather.windKt).toBeLessThanOrEqual(40);
      expect(s.start.distanceNm).toBeGreaterThanOrEqual(5);
      expect(s.clearance).toContain(s.callsign);
    }
  });

  it('honours the requested fix kind and difficulty', () => {
    const s = generateHoldScenario({ fixKind: 'VOR_DME', difficulty: 'hard' }, seeded(3));
    expect(s.fix.kind).toBe('VOR_DME');
    expect(s.fix.dmeNm).toBeGreaterThan(0);
    expect(s.weather.windKt).toBeGreaterThanOrEqual(24);
    // The inbound course of a DME hold runs along the radial, one way or the other.
    expect([s.fix.radial, norm360(s.fix.radial! + 180)]).toContain(s.inboundCourse);
  });

  it('puts a VOR hold on the reciprocal of the inbound course', () => {
    const s = generateHoldScenario({ fixKind: 'VOR' }, seeded(11));
    expect(s.clearance).toContain(`${bearing3(s.inboundCourse + 180)} radial`);
    expect(s.holdSide).toBe(compassPoint(s.inboundCourse + 180));
  });
});

describe('formatting helpers', () => {
  it('speaks north as 360', () => {
    expect(bearing3(0)).toBe('360');
    expect(bearing3(360)).toBe('360');
    expect(bearing3(45)).toBe('045');
  });

  it('names compass points', () => {
    expect(compassPoint(0)).toBe('north');
    expect(compassPoint(135)).toBe('southeast');
    expect(compassPoint(340)).toBe('north');
  });
});
