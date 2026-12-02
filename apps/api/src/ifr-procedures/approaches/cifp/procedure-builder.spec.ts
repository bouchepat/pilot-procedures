import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arcPath, bearing, buildProcedures, distance, projector } from './procedure-builder.js';

// Bellingham (KBLI) and Arlington (KAWO) records copied from FAA CIFP cycle 2612.
const sample = readFileSync(join(import.meta.dirname, 'testing', 'sample.cifp.txt'), 'latin1');

describe('buildProcedures', () => {
  const { cycle, procedures } = buildProcedures(sample);
  const byKey = new Map(procedures.map((p) => [p.key, p]));

  it('reads the cycle from the header', () => {
    expect(cycle).toBe('2612');
  });

  it('builds the ILS with its localizer and glideslope', () => {
    const ils = byKey.get('KBLI:I16')!;
    expect(ils.type).toBe('ILS');
    expect(ils.title).toBe('ILS RWY 16');
    expect(ils.airport.name).toBe('Bellingham Intl');
    expect(ils.navaid).toMatchObject({ kind: 'LOC', ident: 'IBLI', frequency: '108.50' });
    expect(ils.glidepathDeg).toBe(3);
    expect(ils.final.map((l) => `${l.fix.ident}:${l.fix.role}`)).toEqual(['SECOG:IF', 'WUGUT:FAF', 'RW16:MAP']);
    expect(ils.final[1].minAltFt).toBe(2000);
    expect(ils.final[2].minAltFt).toBeNull();
    // The plane is magnetic, so the final course matches the charted 164.
    expect(Math.abs(ils.finalCourse - 164)).toBeLessThan(1);
    expect(ils.runway).toMatchObject({ ident: '16', elevationFt: 163, lengthFt: 6700, tchFt: 51 });
  });

  it('puts the threshold at the origin and the final fix six miles out', () => {
    const ils = byKey.get('KBLI:I16')!;
    const [, faf, map] = ils.final;
    expect(Math.hypot(map.fix.x, map.fix.y)).toBeLessThan(0.01);
    expect(distance(faf.fix, map.fix)).toBeCloseTo(5.6, 0);
    expect(Math.abs(bearing(faf.fix, map.fix) - 164)).toBeLessThan(1);
  });

  it('keeps a step-down fix in the LOC final', () => {
    const loc = byKey.get('KBLI:L16')!;
    expect(loc.type).toBe('LOC');
    expect(loc.glidepathDeg).toBeNull();
    const cepum = loc.final.find((l) => l.fix.ident === 'CEPUM')!;
    expect(cepum.minAltFt).toBe(640);
  });

  it('builds RNAV transitions and marks LPV', () => {
    const rnav = byKey.get('KBLI:R16-Y')!;
    expect(rnav.title).toBe('RNAV (GPS) Y RWY 16');
    expect(rnav.navaid).toBeNull();
    expect(rnav.glidepathDeg).toBe(3);
    const south = byKey.get('KBLI:R34-Y')!;
    expect(south.transitions.map((t) => t.ident).sort()).toEqual(['BUICK', 'IWANY']);
    const buick = south.transitions.find((t) => t.ident === 'BUICK')!;
    expect(buick.legs.at(-1)!.fix.ident).toBe(south.final[0].fix.ident);
  });

  it('leaves out transitions that need a course reversal', () => {
    // The only ILS transition is a hold in lieu of a procedure turn.
    expect(byKey.get('KBLI:I16')!.transitions).toEqual([]);
  });

  it('builds an NDB approach with its beacon', () => {
    const ndb = byKey.get('KAWO:N34')!;
    expect(ndb.type).toBe('NDB');
    expect(ndb.navaid).toMatchObject({ kind: 'NDB', ident: 'AW' });
    expect(ndb.missed).toBe('Climb to 1000, then turn left direct AW, climbing to 2000, then hold at AW.');
  });

  it('skips RNP approaches that need special authorisation', () => {
    expect(byKey.has('KBLI:H16-Z')).toBe(false);
  });
});

describe('geometry', () => {
  it('turns true bearings into magnetic ones', () => {
    const project = projector({ lat: 48, lon: -122 }, 16);
    // One minute of latitude due true north is 1 NM on a bearing of 344 magnetic.
    const p = project({ lat: 48 + 1 / 60, lon: -122 });
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(1, 2);
    expect(bearing({ x: 0, y: 0 }, p)).toBeCloseTo(344, 0);
  });

  it('draws arcs the way they are flown', () => {
    const right = arcPath({ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 0 }, 'R');
    expect(right.length).toBe(19);
    expect(right.every((p) => Math.abs(Math.hypot(p.x, p.y) - 10) < 0.01)).toBe(true);
    expect(right[9].x).toBeGreaterThan(0);
    const left = arcPath({ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 0 }, 'L');
    expect(left.length).toBe(55);
  });
});

// Set CIFP_FILE to a full FAA file to check the whole country builds.
describe.runIf(process.env.CIFP_FILE)('full file', () => {
  it('builds every kind of approach', () => {
    const { procedures } = buildProcedures(readFileSync(process.env.CIFP_FILE!, 'latin1'));
    const count: Record<string, number> = {};
    let withTransitions = 0;
    let bytes = 0;
    for (const p of procedures) {
      count[p.type] = (count[p.type] ?? 0) + 1;
      if (p.transitions.length) withTransitions++;
      bytes += JSON.stringify(p).length;
    }
    console.log(count, { withTransitions, total: procedures.length, avgBytes: Math.round(bytes / procedures.length) });
    for (const type of ['ILS', 'LOC', 'VOR', 'NDB', 'RNAV']) expect(count[type]).toBeGreaterThan(20);
  });
});
