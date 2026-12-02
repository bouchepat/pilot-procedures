import { angleDiff, bearingTo, entrySector, holdFrame, norm360, racetrackPoints, standardRateRadiusNm } from './hold-math';
import type { HoldScenario } from './models';
import { makeScenario } from './testing';

describe('angles', () => {
  it('normalises and differences bearings', () => {
    expect(norm360(-10)).toBe(350);
    expect(norm360(725)).toBe(5);
    expect(angleDiff(10, 350)).toBe(20);
    expect(angleDiff(350, 10)).toBe(-20);
    expect(angleDiff(180, 0)).toBe(180);
  });

  it('measures bearings clockwise from north', () => {
    expect(bearingTo({ x: 0, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(0);
    expect(bearingTo({ x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(90);
    expect(bearingTo({ x: 0, y: 0 }, { x: -1, y: -1 })).toBeCloseTo(225);
  });
});

describe('entrySector', () => {
  // Hold south of the fix, inbound 360. With right turns the pattern is east.
  it('follows the 70-degree rule for right turns', () => {
    expect(entrySector(360, 360, 'right').entry).toBe('direct');
    expect(entrySector(90, 360, 'right').entry).toBe('direct');
    expect(entrySector(300, 360, 'right').entry).toBe('direct');
    // Arriving from the east would need a 270-degree turn to go direct.
    expect(entrySector(270, 360, 'right').entry).toBe('parallel');
    // Arriving from the north-west, heading south-east.
    expect(entrySector(150, 360, 'right').entry).toBe('teardrop');
    // Arriving from the north-east, heading south-west.
    expect(entrySector(220, 360, 'right').entry).toBe('parallel');
  });

  it('mirrors for left turns', () => {
    expect(entrySector(210, 360, 'left').entry).toBe('teardrop');
    expect(entrySector(140, 360, 'left').entry).toBe('parallel');
    expect(entrySector(360, 360, 'left').entry).toBe('direct');
  });

  it('gives each sector its share of the compass', () => {
    const count = { direct: 0, teardrop: 0, parallel: 0 };
    for (let h = 0; h < 360; h++) count[entrySector(h + 0.5, 37, 'right').entry]++;
    expect(count).toEqual({ direct: 180, teardrop: 70, parallel: 110 });
  });

  it('accepts either entry within 5 degrees of a boundary', () => {
    // Heading 180 is the outbound course: the teardrop/parallel boundary.
    expect(entrySector(182, 360, 'right').acceptable.sort()).toEqual(['parallel', 'teardrop']);
    expect(entrySector(360, 360, 'right').acceptable).toEqual(['direct']);
  });
});

describe('hold geometry', () => {
  const scenario: HoldScenario = makeScenario({ inboundCourse: 360, turns: 'right' });

  it('places positions relative to the inbound course', () => {
    const fix = { x: 0, y: 0 };
    // Two miles south of the fix and half a mile east, inbound north.
    const frame = holdFrame({ x: 0.5, y: -2 }, fix, 360);
    expect(frame.along).toBeCloseTo(2);
    expect(frame.cross).toBeCloseTo(0.5);
  });

  it('draws the racetrack on the holding side', () => {
    const tas = 120;
    const points = racetrackPoints(scenario, tas);
    const r = standardRateRadiusNm(tas);
    // Right turns with a northerly inbound course put the pattern to the east and south.
    expect(Math.min(...points.map((p) => p.x))).toBeCloseTo(0, 5);
    expect(Math.max(...points.map((p) => p.x))).toBeCloseTo(2 * r, 5);
    expect(Math.min(...points.map((p) => p.y))).toBeCloseTo(-(tas / 60) - r, 5);
    expect(points[0].x).toBeCloseTo(points[points.length - 1].x, 9);
    expect(points[0].y).toBeCloseTo(points[points.length - 1].y, 9);
  });

  it('mirrors the racetrack for left turns', () => {
    const points = racetrackPoints(makeScenario({ inboundCourse: 360, turns: 'left' }), 120);
    expect(Math.max(...points.map((p) => p.x))).toBeCloseTo(0, 5);
  });
});
