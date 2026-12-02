import { type AircraftState, type Controls, levelState, stepAircraft, throttleForSpeed } from '../../holds/core/flight-model';
import { clamp } from '../../holds/core/hold-math';
import { computeApproachNav, glidepathAltitude, positionOnPath, runwayInSight } from './approach-nav';
import { ApproachTracker } from './approach-tracker';
import type { ApproachResult, ApproachScenario } from './models';
import { makeApproach } from './testing';

function at(s: ApproachScenario, x: number, y: number, altFt = 1700, heading = 360): AircraftState {
  return levelState({ x, y, altFt, heading }, s.approachSpeedKt);
}

function points(result: ApproachResult, key: string): number {
  return result.criteria.find((c) => c.key === key)!.points;
}

describe('positionOnPath', () => {
  const path = [
    { x: 0, y: 0 },
    { x: 0, y: 10 },
    { x: 10, y: 10 },
  ];

  it('measures distance right of the path and distance to its end', () => {
    const p = positionOnPath(path, { x: 1, y: 4 });
    expect(p.crossTrackNm).toBeCloseTo(1);
    expect(p.track).toBeCloseTo(0);
    expect(p.remainingNm).toBeCloseTo(16);
  });

  it('follows the path round a corner', () => {
    const p = positionOnPath(path, { x: 4, y: 11 });
    expect(p.track).toBeCloseTo(90);
    expect(p.crossTrackNm).toBeCloseTo(-1);
    expect(p.remainingNm).toBeCloseTo(6);
  });

  it('goes negative past the end', () => {
    expect(positionOnPath(path, { x: 12, y: 10 }).remainingNm).toBeCloseTo(-2);
  });
});

describe('computeApproachNav', () => {
  it('puts the localizer needle on the side the course is', () => {
    const s = makeApproach({ type: 'ILS' });
    // West of the centreline, so the course is to the right.
    const left = computeApproachNav(at(s, -0.3, -6), s, 0, 360);
    expect(left.flag).toBe('ON');
    expect(left.cdi).toBeGreaterThan(0.5);
    expect(computeApproachNav(at(s, 0.3, -6), s, 0, 360).cdi).toBeLessThan(-0.5);
    expect(computeApproachNav(at(s, 0, -6), s, 0, 360).cdi).toBeCloseTo(0);
  });

  it('shows the glidepath above an aircraft that is low', () => {
    const s = makeApproach({ type: 'ILS' });
    const onPath = glidepathAltitude(s, 4)!;
    expect(onPath).toBeCloseTo(100 + 50 + 4 * 6076.12 * Math.tan((3 * Math.PI) / 180), 0);
    expect(computeApproachNav(at(s, 0, -4, onPath), s, 1, 360).glidepath).toBeCloseTo(0, 1);
    expect(computeApproachNav(at(s, 0, -4, onPath - 200), s, 1, 360).glidepath).toBeGreaterThan(0.4);
    expect(computeApproachNav(at(s, 0, -4, onPath + 200), s, 1, 360).glidepath).toBeLessThan(-0.4);
  });

  it('has no glidepath on a LOC approach', () => {
    const s = makeApproach({ type: 'LOC' });
    expect(computeApproachNav(at(s, 0, -4), s, 1, 360).glidepath).toBeUndefined();
  });

  it('tightens the GPS course after the final approach fix', () => {
    const s = makeApproach({ type: 'RNAV' });
    const before = computeApproachNav(at(s, 0.15, -6), s, 0, 360);
    const after = computeApproachNav(at(s, 0.15, -4), s, 1, 360);
    expect(before.cdi).toBeCloseTo(-0.15);
    expect(after.cdi).toBeCloseTo(-0.5);
    expect(after.distanceToGoNm).toBeCloseTo(4);
    expect(before.distanceToGoNm).toBeCloseTo(6);
    expect(after.bearingPointer).toBeCloseTo(357.85, 0);
  });

  it('reads TO and FROM on a VOR against the selected course', () => {
    const s = makeApproach({ type: 'VOR' });
    const inbound = computeApproachNav(at(s, -0.5, -5), s, 0, 360);
    expect(inbound.flag).toBe('TO');
    expect(inbound.cdi).toBeGreaterThan(0.3);
    expect(computeApproachNav(at(s, -0.5, -5), s, 0, 180).flag).toBe('FROM');
    expect(inbound.dmeNm).toBeGreaterThan(5.5);
  });

  it('gives an NDB a bearing pointer and no course needle', () => {
    const s = makeApproach({ type: 'NDB' });
    const nav = computeApproachNav(at(s, 0, -5), s, 0, 360);
    expect(nav.flag).toBe('OFF');
    expect(nav.bearingPointer).toBeCloseTo(0);
    expect(nav.dmeNm).toBeNull();
  });
});

describe('runwayInSight', () => {
  const s = makeApproach({ ceilingFt: 400, visibilitySm: 1 });

  it('needs the aircraft below the cloud, close enough and looking at it', () => {
    expect(runwayInSight(at(s, 0, -0.5, 450), s)).toBe(true);
    expect(runwayInSight(at(s, 0, -0.5, 550), s)).toBe(false);
    expect(runwayInSight(at(s, 0, -1.5, 450), s)).toBe(false);
    expect(runwayInSight(at(s, 0, -0.5, 450, 180), s)).toBe(false);
  });
});

interface Pilot {
  /** Keeps descending below minimums with nothing in sight. */
  ignoreMinimums?: boolean;
  /** Flies this far right of the centreline. */
  offsetNm?: number;
  baro?: number;
}

/** Flies the approach on the autopilot the way a careful pilot would. */
function fly(s: ApproachScenario, pilot: Pilot = {}): ApproachResult {
  const tracker = new ApproachTracker(s);
  const minimums = s.minimums.altitudeFt;
  const precision = s.procedure.glidepathDeg !== null;
  const baro = pilot.baro ?? s.weather.altimeterInHg;
  let ac = at(s, s.start.x + (pilot.offsetNm ?? 0), s.start.y, s.start.altitudeFt, s.start.heading);
  let t = 0;
  let target = s.start.altitudeFt;
  let rate = 500;
  const dt = 0.05;

  while (!tracker.complete && t < 900) {
    const nav = computeApproachNav(ac, s, tracker.activeIndex, 360);
    const wanted = pilot.offsetNm ?? 0;
    const heading = 360 - clamp((ac.x - wanted) * 60, -30, 30);

    if (tracker.inSight) {
      // Visual: aim at the touchdown zone.
      target = s.procedure.runway.elevationFt;
      rate = precision ? 480 + (nav.glidepathDeviation ?? 0) * 300 : 900;
    } else if (precision) {
      if (nav.glidepathDeviation !== null && nav.glidepathDeviation >= 0) {
        target = pilot.ignoreMinimums ? 0 : minimums;
        rate = 480 + nav.glidepathDeviation * 300;
      }
      if (!pilot.ignoreMinimums && ac.altFt <= minimums + 5) tracker.goMissed(ac);
    } else {
      // Dive and drive: down to each step-down altitude, then the minimum descent altitude.
      target = tracker.floorFt() ?? (pilot.ignoreMinimums ? 0 : minimums);
      rate = 800;
      if (tracker.mapPassed) tracker.goMissed(ac);
    }

    const controls: Controls = {
      roll: 0,
      pitch: 0,
      throttle: throttleForSpeed(s.approachSpeedKt),
      headingMode: true,
      headingBug: (heading + 360) % 360,
      altitudeHold: true,
      altitudeTarget: target,
      baro,
      maxVsFpm: clamp(rate, 100, 1200),
    };
    ac = stepAircraft(ac, controls, s.weather, dt);
    t += dt;
    tracker.update(ac, t, minimums, baro);
  }
  return tracker.finish(t, minimums, baro);
}

describe('ApproachTracker', () => {
  it('scores a well-flown ILS to a landing', () => {
    const result = fly(makeApproach({ type: 'ILS', ceilingFt: 600 }));
    expect(result.outcome).toBe('landed');
    expect(points(result, 'minimums')).toBe(25);
    expect(points(result, 'glidepath')).toBeGreaterThanOrEqual(16);
    expect(points(result, 'lateral')).toBe(25);
    expect(result.score).toBeGreaterThanOrEqual(90);
    expect(result.track.at(-1)![3]).toBe(2);
  });

  it('rewards the missed approach when the weather is below minimums', () => {
    const result = fly(makeApproach({ type: 'ILS', ceilingFt: 100, visibilitySm: 0.5 }));
    expect(result.outcome).toBe('missed');
    expect(points(result, 'minimums')).toBe(25);
  });

  it('gives nothing for going below decision altitude blind', () => {
    const result = fly(makeApproach({ type: 'ILS', ceilingFt: 100, visibilitySm: 0.25 }), { ignoreMinimums: true });
    expect(['terrain', 'landed', 'unstable', 'overflown']).toContain(result.outcome);
    expect(points(result, 'minimums')).toBe(0);
    expect(result.criteria.find((c) => c.key === 'minimums')!.detail).toContain('below the decision altitude');
  });

  it('marks down a localizer flown off to one side', () => {
    const centred = fly(makeApproach({ type: 'LOC', ceilingFt: 900 }));
    const offset = fly(makeApproach({ type: 'LOC', ceilingFt: 900 }), { offsetNm: 0.25 });
    expect(points(centred, 'lateral')).toBe(25);
    expect(points(offset, 'lateral')).toBeLessThan(15);
  });

  it('scores a non-precision descent with a step-down fix', () => {
    const result = fly(makeApproach({ type: 'LOC', ceilingFt: 700, stepdownFt: 900 }));
    expect(points(result, 'descent')).toBe(20);
    expect(points(result, 'minimums')).toBeGreaterThanOrEqual(10);
    expect(['landed', 'unstable']).toContain(result.outcome);
  });

  it('goes missed at the missed approach point of a non-precision approach in cloud', () => {
    const result = fly(makeApproach({ type: 'VOR', ceilingFt: 200, visibilitySm: 0.5 }));
    expect(result.outcome).toBe('missed');
    expect(points(result, 'minimums')).toBe(25);
    expect(points(result, 'descent')).toBe(20);
  });

  it('catches a descent below the step-down altitude', () => {
    const s = makeApproach({ type: 'LOC', ceilingFt: 200, visibilitySm: 0.5, stepdownFt: 900 });
    // Remove the limit from what the pilot sees, but keep scoring against it.
    const tracker = new ApproachTracker(s);
    let ac = at(s, 0, -5.5, 1700);
    let t = 0;
    while (!tracker.mapPassed && t < 600) {
      ac = stepAircraft(
        ac,
        { roll: 0, pitch: 0, throttle: throttleForSpeed(90), headingMode: true, headingBug: 360, altitudeHold: true, altitudeTarget: 500, baro: 29.92, maxVsFpm: 1000 },
        s.weather,
        0.05,
      );
      t += 0.05;
      tracker.update(ac, t, 500, 29.92);
    }
    tracker.goMissed(ac);
    const result = tracker.finish(t, 500, 29.92);
    expect(points(result, 'descent')).toBe(10);
    expect(result.criteria.find((c) => c.key === 'descent')!.detail).toContain('below a step-down altitude');
  });

  it('notices a wrong altimeter setting', () => {
    const result = fly(makeApproach({ type: 'ILS', ceilingFt: 600 }), { baro: 30.12 });
    expect(points(result, 'altimeter')).toBe(0);
  });

  it('ends the flight when the pilot flies on past the missed approach point', () => {
    const s = makeApproach({ type: 'NDB', ceilingFt: 200, visibilitySm: 0.5 });
    const tracker = new ApproachTracker(s);
    let ac = at(s, 0, -5.5, 500);
    let t = 0;
    while (!tracker.complete && t < 300) {
      ac = stepAircraft(
        ac,
        { roll: 0, pitch: 0, throttle: throttleForSpeed(90), headingMode: true, headingBug: 360, altitudeHold: true, altitudeTarget: 500, baro: 29.92 },
        s.weather,
        0.05,
      );
      t += 0.05;
      tracker.update(ac, t, 500, 29.92);
    }
    expect(tracker.outcome).toBe('overflown');
  });

  it('scores an abandoned flight without crashing', () => {
    const s = makeApproach();
    const tracker = new ApproachTracker(s);
    tracker.update(at(s, 0, -8), 1, 300, 29.92);
    const result = tracker.finish(1, 300, 29.92);
    expect(result.outcome).toBe('abandoned');
    expect(points(result, 'lateral')).toBe(0);
    expect(points(result, 'minimums')).toBe(0);
  });
});
