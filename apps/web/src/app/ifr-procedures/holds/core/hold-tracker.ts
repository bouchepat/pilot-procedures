import type { AircraftState } from './flight-model';
import {
  angleDiff,
  bearingTo,
  distance,
  entrySector,
  fixPosition,
  holdFrame,
  outboundCourse,
  sideSign,
} from './hold-math';
import {
  PHASES,
  type Criterion,
  type HoldEntry,
  type HoldPhase,
  type HoldResult,
  type HoldScenario,
  type LapRecord,
  type Vec,
} from './models';

interface Sample {
  t: number;
  x: number;
  y: number;
  alt: number;
  ias: number;
  heading: number;
  track: number;
  bank: number;
  phase: HoldPhase;
}

const SAMPLE_PERIOD = 0.5;
/** A pass counts as crossing the fix when it comes at least this close. */
const FIX_CAPTURE_NM = 1.0;
const WINGS_LEVEL = 7;
/** Laps to fly after the entry before the exercise ends by itself. */
export const TARGET_LAPS = 2;

/**
 * Follows the aircraft through a hold: works out which phase it is in,
 * times the legs, and scores the result at the end.
 *
 * Feed it every simulation step through `update`.
 */
export class HoldTracker {
  phase: HoldPhase = 'approach';
  /** Entry the pilot committed to before the fix. */
  answer: HoldEntry | null = null;
  /** Entry for the heading actually flown across the fix, once crossed. */
  entryAtFix: ReturnType<typeof entrySector> | null = null;
  entryFlown: HoldEntry | null = null;
  readonly laps: LapRecord[] = [];
  /** Fix crossings so far. The first one starts the entry. */
  crossings = 0;
  /** Time the current leg timer started, for the coach display. */
  legStartedAt: number | null = null;
  /** True once the entry is complete and at least `TARGET_LAPS` laps are flown. */
  complete = false;

  private readonly fix: Vec;
  private readonly samples: Sample[] = [];
  private lastSampleAt = -Infinity;
  private prevDist = Infinity;
  private closing = false;
  private minDist = Infinity;
  private lastCrossingAt = -Infinity;
  private firstMissNm = 0;
  private entryStartIndex = 0;
  private inboundStartedAt: number | null = null;
  private outboundStartedAt: number | null = null;
  private outboundSec: number | null = null;
  private outboundEndNm: number | null = null;
  private bankedSince: number | null = null;
  private bankedAtNm = 0;

  constructor(private readonly s: HoldScenario) {
    this.fix = fixPosition(s);
  }

  /** Entry for an aircraft flying the cleared route straight to the fix. */
  get plannedEntry() {
    return entrySector(this.s.start.heading, this.s.inboundCourse, this.s.turns);
  }

  update(ac: AircraftState, t: number): void {
    const pos = { x: ac.x, y: ac.y };
    const dist = distance(pos, this.fix);
    const frame = holdFrame(pos, this.fix, this.s.inboundCourse);
    const inbound = this.s.inboundCourse;
    const outbound = outboundCourse(this.s);
    const level = Math.abs(ac.bank) < WINGS_LEVEL;

    // Fix passage: the distance stops shrinking close to the fix.
    if (dist < this.prevDist - 1e-6) {
      this.closing = true;
      this.minDist = Math.min(this.minDist, dist);
    } else if (this.closing && dist > this.prevDist + 1e-6) {
      this.closing = false;
      if (this.minDist < FIX_CAPTURE_NM && t - this.lastCrossingAt > 45) {
        this.onFixCrossing(ac, t, this.minDist);
      }
      this.minDist = Infinity;
    }
    this.prevDist = dist;

    switch (this.phase) {
      case 'entry':
        if (
          t - this.lastCrossingAt > 30 &&
          level &&
          frame.along > 0.3 &&
          Math.abs(angleDiff(ac.track, inbound)) < 25
        ) {
          this.entryFlown = this.classifyEntry();
          this.beginInbound(t);
        }
        break;
      case 'outboundTurn':
        if (level && Math.abs(angleDiff(ac.track, outbound)) < 30) {
          this.phase = 'outbound';
          this.bankedSince = null;
        }
        this.startOutboundTimerIfAbeam(frame.along, level, t);
        break;
      case 'outbound':
        this.startOutboundTimerIfAbeam(frame.along, level, t);
        // Remember when the aircraft rolled into a turn; it only counts as the
        // inbound turn once the track has really left the outbound course, so
        // small heading corrections do not end the leg.
        if (Math.abs(ac.bank) > 10) {
          if (this.bankedSince === null) {
            this.bankedSince = t;
            this.bankedAtNm = dist;
          }
        } else if (Math.abs(ac.bank) < 5) {
          this.bankedSince = null;
        }
        if (this.bankedSince !== null && Math.abs(angleDiff(ac.track, outbound)) > 45) {
          this.phase = 'inboundTurn';
          this.outboundSec = this.outboundStartedAt === null ? null : this.bankedSince - this.outboundStartedAt;
          this.outboundEndNm = this.bankedAtNm;
          this.legStartedAt = null;
        }
        break;
      case 'inboundTurn':
        if (level && frame.along > 0.2 && Math.abs(angleDiff(ac.track, inbound)) < 25) {
          this.beginInbound(t);
        }
        break;
    }

    if (t - this.lastSampleAt >= SAMPLE_PERIOD) {
      this.lastSampleAt = t;
      this.samples.push({
        t,
        x: ac.x,
        y: ac.y,
        alt: ac.altFt,
        ias: ac.iasKt,
        heading: ac.heading,
        track: ac.track,
        bank: ac.bank,
        phase: this.phase,
      });
    }
  }

  private beginInbound(t: number): void {
    this.phase = 'inbound';
    this.inboundStartedAt = t;
    this.legStartedAt = t;
  }

  private startOutboundTimerIfAbeam(along: number, level: boolean, t: number): void {
    // Outbound timing starts abeam the fix, or at wings level if that comes later.
    if (this.outboundStartedAt === null && along >= 0 && level) {
      this.outboundStartedAt = t;
      this.legStartedAt = t;
    }
  }

  private onFixCrossing(ac: AircraftState, t: number, missNm: number): void {
    this.crossings++;
    this.lastCrossingAt = t;

    if (this.crossings === 1) {
      this.firstMissNm = missNm;
      this.entryAtFix = entrySector(ac.heading, this.s.inboundCourse, this.s.turns);
      this.entryStartIndex = this.samples.length;
      this.phase = 'entry';
      this.legStartedAt = t;
      return;
    }

    if (this.crossings === 2) {
      // The entry ends at the second crossing, however it was flown.
      this.entryFlown ??= this.classifyEntry();
    } else {
      this.laps.push({
        inboundSec: this.inboundStartedAt === null ? null : t - this.inboundStartedAt,
        outboundSec: this.outboundSec,
        outboundEndNm: this.outboundEndNm,
        meanCrossTrackNm: this.meanCrossTrack(t - 30, t),
        fixMissNm: missNm,
      });
      if (this.laps.length >= TARGET_LAPS) this.complete = true;
    }

    this.phase = 'outboundTurn';
    this.inboundStartedAt = null;
    this.outboundStartedAt = null;
    this.outboundSec = null;
    this.outboundEndNm = null;
    this.bankedSince = null;
    this.legStartedAt = null;
  }

  private meanCrossTrack(from: number, to: number): number | null {
    const window = this.samples.filter((p) => p.t >= from && p.t <= to);
    if (window.length === 0) return null;
    const sum = window.reduce(
      (acc, p) => acc + Math.abs(holdFrame(p, this.fix, this.s.inboundCourse).cross),
      0,
    );
    return sum / window.length;
  }

  /**
   * Names the entry from the track flown since the first fix crossing.
   *
   * The last big turn (100 degrees or more) decides parallel: it is the one
   * made away from the holding side. Teardrop and direct both finish with a
   * big turn in the hold's direction; a teardrop reaches it on a straight
   * line that leaves the fix diverging from the outbound course.
   */
  private classifyEntry(): HoldEntry | null {
    const entry = this.samples.slice(this.entryStartIndex);
    if (entry.length < 10) return null;
    const sign = sideSign(this.s.turns);

    // Split the entry into turns, using the heading change over ~2 s so
    // turbulence and small corrections do not chop a turn into pieces.
    interface Turn {
      start: number;
      end: number;
      dir: number;
      degrees: number;
    }
    const turns: Turn[] = [];
    for (let i = 1; i < entry.length; i++) {
      const a = entry[Math.max(0, i - 2)];
      const b = entry[Math.min(entry.length - 1, i + 2)];
      const rate = angleDiff(b.heading, a.heading) / Math.max(b.t - a.t, 0.1);
      if (Math.abs(rate) < 1.2) continue;
      const dir = Math.sign(rate);
      const step = Math.abs(angleDiff(entry[i].heading, entry[i - 1].heading));
      const last = turns[turns.length - 1];
      if (last && last.dir === dir && entry[i].t - entry[last.end].t < 3) {
        last.end = i;
        last.degrees += step;
      } else {
        turns.push({ start: i, end: i, dir, degrees: step });
      }
    }

    const bigIndex = turns.findLastIndex((turn) => turn.degrees >= 100);
    if (bigIndex < 0) return null;
    const big = turns[bigIndex];
    if (big.dir !== sign) return 'parallel';

    // Straight segment between the previous real turn and the big one.
    const before = turns.slice(0, bigIndex).findLast((turn) => turn.degrees >= 20);
    const straight = entry.slice(before ? before.end : 0, big.start);
    if (straight.length < 6) return 'direct';

    const first = straight[0];
    const last = straight[straight.length - 1];
    // The holding side is left of the outbound course for right turns.
    const divergence = -sign * angleDiff(bearingTo(first, last), outboundCourse(this.s));
    const startsNearFix = distance(first, this.fix) < 0.9;
    return divergence >= 15 && divergence <= 55 && startsNearFix ? 'teardrop' : 'direct';
  }

  /** Scores what has been flown so far. */
  finish(durationSec: number, pilotBaro: number): HoldResult {
    const s = this.s;
    const recommended = this.entryAtFix ?? this.plannedEntry;
    const criteria: Criterion[] = [];
    const add = (key: string, label: string, points: number, maxPoints: number, detail: string) =>
      criteria.push({ key, label, points: Math.round(points), maxPoints, detail });

    // Entry chosen.
    const planned = this.plannedEntry;
    const choiceOk =
      this.answer !== null &&
      (planned.acceptable.includes(this.answer) || recommended.acceptable.includes(this.answer));
    add(
      'entryChoice',
      'Entry chosen',
      choiceOk ? 15 : 0,
      15,
      this.answer === null
        ? `No entry was selected before the fix. A ${recommended.entry} entry fits this arrival.`
        : choiceOk
          ? `You chose ${this.answer}, which fits this arrival.`
          : `You chose ${this.answer}. A ${recommended.entry} entry fits this arrival.`,
    );

    // Entry flown.
    // Wind can swing the heading at the fix away from the cleared route, so an
    // entry that suits either one counts.
    const flownOk =
      this.entryFlown !== null &&
      (recommended.acceptable.includes(this.entryFlown) || planned.acceptable.includes(this.entryFlown));
    add(
      'entryFlown',
      'Entry flown',
      flownOk ? 15 : 0,
      15,
      this.crossings === 0
        ? 'The aircraft never reached the fix.'
        : this.entryFlown === null
          ? 'The entry was not completed.'
          : flownOk
            ? `The track matches a ${this.entryFlown} entry.`
            : `The track looks like a ${this.entryFlown} entry. A ${recommended.entry} entry fits this arrival.`,
    );

    // First fix passage.
    const miss = this.firstMissNm;
    add(
      'fixPassage',
      'Fix passage',
      this.crossings === 0 ? 0 : miss <= 0.3 ? 10 : miss <= 0.6 ? 5 : 0,
      10,
      this.crossings === 0
        ? 'The aircraft never reached the fix.'
        : `Passed ${miss.toFixed(2)} NM from the fix on arrival.`,
    );

    // Everything else is judged from the first fix crossing onward.
    const inHold = this.samples.slice(this.entryStartIndex);
    const held = this.crossings > 0 && inHold.length > 0;

    const maxAltError = held ? Math.max(...inHold.map((p) => Math.abs(p.alt - s.altitudeFt))) : 0;
    const baroWrong = Math.abs(pilotBaro - s.weather.altimeterInHg) > 0.015;
    add(
      'altitude',
      'Altitude',
      !held ? 0 : maxAltError <= 100 ? 15 : maxAltError <= 200 ? 8 : 0,
      15,
      !held
        ? 'Not assessed: the hold was never entered.'
        : `Largest deviation from ${s.altitudeFt.toLocaleString('en-US')} ft was ${Math.round(maxAltError)} ft.` +
            (baroWrong
              ? ` The altimeter was set to ${pilotBaro.toFixed(2)}; the clearance gave ${s.weather.altimeterInHg.toFixed(2)}.`
              : ''),
    );

    const onSpeed = held ? inHold.filter((p) => Math.abs(p.ias - s.holdSpeedKt) <= 10).length / inHold.length : 0;
    add(
      'speed',
      'Holding speed',
      !held ? 0 : onSpeed >= 0.9 ? 10 : onSpeed >= 0.7 ? 6 : onSpeed >= 0.5 ? 3 : 0,
      10,
      !held
        ? 'Not assessed: the hold was never entered.'
        : `Within 10 kt of ${s.holdSpeedKt} kt for ${Math.round(onSpeed * 100)}% of the time in the hold.`,
    );

    // Leg length: time inbound, or distance outbound for DME legs.
    if (s.leg.type === 'time') {
      const target = s.leg.minutes * 60;
      const timed = this.laps.map((l) => l.inboundSec).filter((v): v is number => v !== null);
      const meanError = timed.length ? timed.reduce((a, v) => a + Math.abs(v - target), 0) / timed.length : null;
      add(
        'legLength',
        'Inbound leg time',
        meanError === null ? 0 : meanError <= 6 ? 20 : meanError <= 12 ? 14 : meanError <= 20 ? 8 : 0,
        20,
        meanError === null
          ? 'No lap was completed with an established inbound leg.'
          : `Inbound legs took ${timed.map((v) => `${Math.round(v)} s`).join(', ')} against a ${target} s target.`,
      );
    } else {
      const target = s.leg.nm;
      const ends = this.laps.map((l) => l.outboundEndNm).filter((v): v is number => v !== null);
      const meanError = ends.length ? ends.reduce((a, v) => a + Math.abs(v - target), 0) / ends.length : null;
      add(
        'legLength',
        'Outbound leg length',
        meanError === null ? 0 : meanError <= 0.4 ? 20 : meanError <= 0.8 ? 14 : meanError <= 1.2 ? 8 : 0,
        20,
        meanError === null
          ? 'No lap was completed.'
          : `Turned inbound ${ends.map((v) => `${v.toFixed(1)} NM`).join(', ')} from the fix against ${target} NM legs.`,
      );
    }

    const xte = this.laps.map((l) => l.meanCrossTrackNm).filter((v): v is number => v !== null);
    const meanXte = xte.length ? xte.reduce((a, v) => a + v, 0) / xte.length : null;
    add(
      'tracking',
      'Inbound course tracking',
      meanXte === null ? 0 : meanXte <= 0.15 ? 15 : meanXte <= 0.3 ? 10 : meanXte <= 0.6 ? 5 : 0,
      15,
      meanXte === null
        ? 'No lap was completed.'
        : `Averaged ${meanXte.toFixed(2)} NM off the inbound course over the last 30 s before the fix.`,
    );

    return {
      score: criteria.reduce((a, c) => a + c.points, 0),
      durationSec: Math.round(durationSec),
      lapsCompleted: this.laps.length,
      entryAnswered: this.answer,
      entryRecommended: recommended.entry,
      entryFlown: this.entryFlown,
      criteria,
      laps: [...this.laps],
      track: this.exportTrack(),
    };
  }

  /** Track so far as [x, y, altitude, phaseIndex], thinned to at most `maxPoints`. */
  exportTrack(maxPoints = 1500): number[][] {
    const stride = Math.max(1, Math.ceil(this.samples.length / maxPoints));
    const out: number[][] = [];
    for (let i = 0; i < this.samples.length; i += stride) {
      const p = this.samples[i];
      out.push([Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000, Math.round(p.alt), PHASES.indexOf(p.phase)]);
    }
    return out;
  }
}
