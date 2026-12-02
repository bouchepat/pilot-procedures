import { type AircraftState, type Controls, initialState, stepAircraft, throttleForSpeed } from './flight-model';
import { DEG, bearingTo, clamp, fixPosition, holdFrame, norm360, outboundCourse, sideSign } from './hold-math';
import { HoldTracker } from './hold-tracker';
import type { HoldEntry, HoldResult, HoldScenario } from './models';
import { makeScenario } from './testing';

const DT = 0.05;

/**
 * Flies a scenario by the book on the heading bug, the way a pilot using the
 * trainer would, and returns the scored result.
 */
function flyByTheBook(s: HoldScenario, options: { baro?: number; answer?: HoldEntry } = {}): HoldResult {
  const fix = fixPosition(s);
  const tracker = new HoldTracker(s);
  tracker.answer = options.answer ?? tracker.plannedEntry.entry;
  const sign = sideSign(s.turns);
  const inbound = s.inboundCourse;
  const outbound = outboundCourse(s);
  const baro = options.baro ?? s.weather.altimeterInHg;

  let ac: AircraftState = initialState(s, fix, 110);
  // Wind correction angle to hold a course: positive means steer right of it.
  const wca = (course: number) =>
    (Math.asin(clamp((s.weather.windKt * Math.sin((s.weather.windDir - course) * DEG)) / ac.tasKt, -1, 1)) / DEG);
  let bug = ac.heading;
  let t = 0;

  type Step =
    | { kind: 'toFix' }
    | { kind: 'turn'; target: number; dir: number; then: Step }
    | { kind: 'hold'; heading: number; seconds: number; fromAbeam: boolean; startedAt: number | null; then: Step }
    | { kind: 'trackInbound' };

  const lap = (): Step => ({
    kind: 'turn',
    target: outbound,
    dir: sign,
    then: {
      kind: 'hold',
      // Triple the inbound correction on the way out, as the textbooks suggest.
      heading: norm360(outbound - 3 * wca(inbound)),
      seconds: 60,
      fromAbeam: true,
      startedAt: null,
      then: { kind: 'turn', target: inbound, dir: sign, then: { kind: 'trackInbound' } },
    },
  });

  const entryPlan = (entry: HoldEntry): Step => {
    if (entry === 'direct') return lap();
    if (entry === 'teardrop') {
      const heading = norm360(outbound - 30 * sign);
      return {
        kind: 'hold',
        heading,
        seconds: 60,
        fromAbeam: false,
        startedAt: null,
        then: { kind: 'turn', target: inbound, dir: sign, then: { kind: 'trackInbound' } },
      };
    }
    return {
      kind: 'hold',
      heading: outbound,
      seconds: 60,
      fromAbeam: false,
      startedAt: null,
      // Turn away from the holding side, then let the tracking law intercept.
      then: { kind: 'turn', target: norm360(inbound + 40 * sign), dir: -sign, then: { kind: 'trackInbound' } },
    };
  };

  let step: Step = { kind: 'toFix' };
  let seenCrossings = 0;

  while (t < 30 * 60 && !tracker.complete) {
    if (tracker.crossings !== seenCrossings) {
      seenCrossings = tracker.crossings;
      step = seenCrossings === 1 ? entryPlan(tracker.entryAtFix!.entry) : lap();
    }

    const frame = holdFrame(ac, fix, inbound);
    switch (step.kind) {
      case 'toFix':
        bug = norm360(bearingTo(ac, fix) + wca(bearingTo(ac, fix)));
        break;
      case 'turn': {
        const remaining = norm360((step.target - ac.heading) * step.dir);
        if (remaining < 2 || remaining > 358) {
          step = step.then;
        } else {
          // Lead the bug so the turn keeps going the intended way round.
          bug = remaining > 90 ? norm360(ac.heading + step.dir * 80) : step.target;
        }
        break;
      }
      case 'hold':
        bug = step.heading;
        if (step.startedAt === null && (!step.fromAbeam || frame.along >= 0) && Math.abs(ac.bank) < 5) {
          step.startedAt = t;
        }
        if (step.startedAt !== null && t - step.startedAt >= step.seconds) step = step.then;
        break;
      case 'trackInbound':
        // Steer toward the course in proportion to the distance off it.
        bug = norm360(inbound + wca(inbound) - clamp(frame.cross * 60, -40, 40));
        break;
    }

    const controls: Controls = {
      roll: 0,
      pitch: 0,
      throttle: throttleForSpeed(s.holdSpeedKt),
      headingMode: true,
      headingBug: bug,
      altitudeHold: true,
      altitudeTarget: s.altitudeFt,
      baro,
    };
    ac = stepAircraft(ac, controls, s.weather, DT, () => 0.5);
    t += DT;
    tracker.update(ac, t);
  }

  return tracker.finish(t, baro);
}

function startFrom(heading: number, distanceNm = 4) {
  return { bearingFromFix: norm360(heading + 180), distanceNm, heading };
}

describe('HoldTracker', () => {
  const cases: { name: string; turns: 'right' | 'left'; heading: number; entry: HoldEntry }[] = [
    { name: 'direct entry, right turns', turns: 'right', heading: 360, entry: 'direct' },
    { name: 'direct entry from abeam, right turns', turns: 'right', heading: 90, entry: 'direct' },
    { name: 'teardrop entry, right turns', turns: 'right', heading: 150, entry: 'teardrop' },
    { name: 'parallel entry, right turns', turns: 'right', heading: 220, entry: 'parallel' },
    { name: 'direct entry, left turns', turns: 'left', heading: 20, entry: 'direct' },
    { name: 'teardrop entry, left turns', turns: 'left', heading: 210, entry: 'teardrop' },
    { name: 'parallel entry, left turns', turns: 'left', heading: 140, entry: 'parallel' },
  ];

  for (const c of cases) {
    it(`recognises and scores a ${c.name}`, () => {
      const result = flyByTheBook(makeScenario({ turns: c.turns, start: startFrom(c.heading) }));
      expect(result.entryRecommended).toBe(c.entry);
      expect(result.entryFlown).toBe(c.entry);
      expect(result.lapsCompleted).toBe(2);
      for (const lap of result.laps) {
        expect(lap.inboundSec).toBeGreaterThan(45);
        expect(lap.inboundSec).toBeLessThan(75);
        expect(lap.meanCrossTrackNm).toBeLessThan(0.2);
      }
      expect(result.score).toBeGreaterThanOrEqual(90);
    });
  }

  it('scores the wrong entry answer as wrong', () => {
    const result = flyByTheBook(makeScenario({ start: startFrom(150) }), { answer: 'parallel' });
    const choice = result.criteria.find((c) => c.key === 'entryChoice')!;
    expect(choice.points).toBe(0);
    expect(choice.detail).toContain('teardrop');
  });

  it('catches an altimeter that was never set', () => {
    const scenario = makeScenario();
    scenario.weather = { ...scenario.weather, altimeterInHg: 30.32 };
    const result = flyByTheBook(scenario, { baro: 29.92 });
    const altitude = result.criteria.find((c) => c.key === 'altitude')!;
    expect(altitude.points).toBe(0);
    expect(altitude.detail).toContain('29.92');
  });

  it('holds over a DME fix with distance legs', () => {
    const scenario = makeScenario({
      fix: { kind: 'VOR_DME', navaid: { ident: 'TST', name: 'Test', frequency: '113.00' }, radial: 180, dmeNm: 10 },
      leg: { type: 'distance', nm: 4 },
      start: startFrom(30),
    });
    const result = flyByTheBook(scenario);
    expect(result.lapsCompleted).toBe(2);
    expect(result.criteria.find((c) => c.key === 'legLength')!.label).toBe('Outbound leg length');
  });

  it('reports an unfinished flight without inventing laps', () => {
    const tracker = new HoldTracker(makeScenario());
    const result = tracker.finish(12, 29.92);
    expect(result.lapsCompleted).toBe(0);
    expect(result.entryFlown).toBeNull();
    expect(result.score).toBe(0);
  });

  it('still tracks the hold in a strong crosswind', () => {
    const scenario = makeScenario({ start: startFrom(360) });
    scenario.weather = { ...scenario.weather, windDir: 270, windKt: 30 };
    const result = flyByTheBook(scenario);
    expect(result.lapsCompleted).toBe(2);
    expect(result.entryFlown).toBe('direct');
  });
});

