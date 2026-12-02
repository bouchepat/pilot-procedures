import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildProcedures } from './cifp/procedure-builder.js';
import { type Rng, generateApproachScenario, typicalMinimums } from './scenario-generator.js';

const sample = readFileSync(join(import.meta.dirname, 'cifp', 'testing', 'sample.cifp.txt'), 'latin1');
const procedures = new Map(buildProcedures(sample).procedures.map((p) => [p.key, p]));
const ils = procedures.get('KBLI:I16')!;
const loc = procedures.get('KBLI:L16')!;
const rnav = procedures.get('KBLI:R34-Y')!;

/** Deterministic generator so a failing case can be replayed. */
function seeded(seed: number): Rng {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const bearing = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  ((Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI + 360) % 360;

describe('generateApproachScenario', () => {
  it('uses typical minimums for the kind of approach', () => {
    expect(typicalMinimums(ils)).toEqual({ kind: 'DA', heightFt: 200, altitudeFt: 363 });
    expect(typicalMinimums(rnav)).toMatchObject({ kind: 'DA', heightFt: 250 });
    const mda = typicalMinimums(loc);
    expect(mda.kind).toBe('MDA');
    expect(mda.altitudeFt % 20).toBe(0);
    expect(mda.heightFt).toBeGreaterThanOrEqual(400);
  });

  it('vectors the aircraft onto final outside the final approach fix', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = generateApproachScenario(ils, { start: 'vectors' }, seeded(seed));
      expect(s.startMode).toBe('vectors');
      expect(s.route.map((l) => l.fix.ident)).toEqual(['WUGUT', 'RW16']);
      expect(s.start.altitudeFt).toBe(2000);
      const faf = s.route[0].fix;
      const inbound = bearing(faf, s.route[1].fix);
      // A 30-degree intercept, give or take the rounding to a 10-degree heading.
      const cut = Math.abs(((s.start.heading - inbound + 540) % 360) - 180);
      expect(cut).toBeGreaterThan(24);
      expect(cut).toBeLessThan(36);
      // Farther from the runway than the final approach fix is.
      expect(Math.hypot(s.start.x, s.start.y)).toBeGreaterThan(Math.hypot(faf.x, faf.y) + 2);
      expect(s.clearance).toContain('until established on the localizer, cleared ILS RWY 16 approach');
      expect(s.clearance).toMatch(/^N\d{3}[A-Z]{2}, \d+ miles from WUGUT, fly heading \d{3}, maintain 2,000/);
    }
  });

  it('starts a transition short of its first fix, pointing at it', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = generateApproachScenario(rnav, { start: 'transition' }, seeded(seed));
      expect(s.startMode).toBe('transition');
      const first = s.route[0].fix;
      expect(['BUICK', 'IWANY']).toContain(first.ident);
      expect(s.transition).toBe(first.ident);
      expect(s.route.at(-1)!.fix.role).toBe('MAP');
      // No fix appears twice where the transition joins the final segment.
      const idents = s.route.map((l) => l.fix.ident);
      expect(new Set(idents).size).toBe(idents.length);
      expect(Math.hypot(s.start.x - first.x, s.start.y - first.y)).toBeCloseTo(3, 1);
      const off = Math.abs(((s.start.heading - bearing(s.start, first) + 540) % 360) - 180);
      expect(off).toBeLessThan(1);
      expect(s.start.altitudeFt).toBeGreaterThanOrEqual(3000);
      expect(s.clearance).toContain(`cleared direct ${first.ident}`);
    }
  });

  it('falls back to vectors when no transition can be flown', () => {
    expect(generateApproachScenario(ils, { start: 'transition' }, seeded(3)).startMode).toBe('vectors');
  });

  it('sets the weather either side of minimums', () => {
    let above = 0;
    let below = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const s = generateApproachScenario(loc, {}, seeded(seed));
      expect(s.weather.report.startsWith('KBLI ')).toBe(true);
      expect(s.weather.ceilingFt % 100).toBe(0);
      if (s.weather.ceilingFt >= s.minimums.heightFt + 100) above++;
      else if (s.weather.ceilingFt < s.minimums.heightFt) below++;
      else throw new Error(`ceiling ${s.weather.ceilingFt} too close to minimums ${s.minimums.heightFt}`);
    }
    expect(above).toBeGreaterThan(90);
    expect(below).toBeGreaterThan(40);
  });

  it('scales wind with difficulty', () => {
    for (let seed = 1; seed <= 30; seed++) {
      expect(generateApproachScenario(ils, { difficulty: 'easy' }, seeded(seed)).weather.windKt).toBeLessThanOrEqual(7);
      expect(generateApproachScenario(ils, { difficulty: 'hard' }, seeded(seed)).weather.windKt).toBeGreaterThanOrEqual(18);
    }
  });
});
