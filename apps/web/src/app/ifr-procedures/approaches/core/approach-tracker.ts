import type { AircraftState } from '../../holds/core/flight-model';
import { clamp, distance } from '../../holds/core/hold-math';
import { computeApproachNav, fafIndex, legPath, positionOnPath, runwayFrame, runwayInSight } from './approach-nav';
import {
  APPROACH_PHASES,
  type ApproachPhase,
  type ApproachResult,
  type ApproachScenario,
  type Criterion,
  type Outcome,
} from './models';

/** A fix counts as passed within this distance, or once abeam it and this close. */
const FIX_RADIUS_NM = 0.25;
const ABEAM_RADIUS_NM = 2;
/** Flying this far past the missed approach point without the runway ends the flight. */
const OVERFLOWN_NM = 1;
/** A go-around started at decision altitude may sink this far through it. */
const DA_DIP_FT = 50;
const MDA_DIP_FT = 20;
const TRACK_INTERVAL_SEC = 1;
const MAX_TRACK_POINTS = 2500;

interface Mean {
  sum: number;
  n: number;
}

function mean(m: Mean): number | null {
  return m.n ? m.sum / m.n : null;
}

/** Full points at or under `good`, none at or over `bad`, linear between. */
function grade(value: number, good: number, bad: number, max: number): number {
  return Math.round(max * clamp((bad - value) / (bad - good), 0, 1));
}

/**
 * Follows a flight down an approach: which leg is active, when the final
 * approach fix and missed approach point go by, when the runway comes into
 * sight and how the flight ends. `finish` turns what it saw into a score.
 */
export class ApproachTracker {
  activeIndex = 0;
  phase: ApproachPhase = 'initial';
  inSight = false;
  mapPassed = false;
  /** Set once the flight has ended by itself. */
  outcome: Outcome | null = null;

  private readonly faf: number;
  private fafPassedAt: number | null = null;
  private baroAtFaf: number | null = null;
  private worstBelowInitial = 0;
  private worstBelowStepdown = 0;
  private readonly lateral: Mean = { sum: 0, n: 0 };
  private readonly vertical: Mean = { sum: 0, n: 0 };
  private readonly speed: Mean = { sum: 0, n: 0 };
  /** Lowest altitude reached without the runway in sight. */
  private lowestBlind = Infinity;
  /** Lowest altitude reached before the missed approach point. */
  private lowestBeforeMap = Infinity;
  private sightedAt: number | null = null;
  private missed: { altFt: number; inSight: boolean; mapPassed: boolean; distanceToGoNm: number } | null = null;
  private landing: { heightFt: number; crossNm: number } | null = null;
  private lastAlong: number | null = null;
  private readonly track: number[][] = [];
  private lastTrackAt = -Infinity;
  private distanceToGo = 0;

  constructor(private readonly s: ApproachScenario) {
    this.faf = fafIndex(s.route);
  }

  get complete(): boolean {
    return this.outcome !== null;
  }

  /** Lowest altitude the procedure allows right now, before minimums apply. Null when there is none. */
  floorFt(): number | null {
    const leg = this.s.route[this.activeIndex];
    return leg.fix.role === 'MAP' ? null : leg.minAltFt;
  }

  /** Call after every step of the flight model. `minimumsFt` is what the pilot has set. */
  update(ac: AircraftState, t: number, minimumsFt: number, baro: number): void {
    if (this.outcome) return;
    const s = this.s;
    const here = { x: ac.x, y: ac.y };
    const runway = s.procedure.runway;

    this.sequence(here, t, baro);
    const nav = computeApproachNav(ac, s, this.activeIndex, s.procedure.finalCourse);
    this.distanceToGo = nav.distanceToGoNm;

    if (!this.inSight && runwayInSight(ac, s)) {
      this.inSight = true;
      this.sightedAt = ac.altFt;
      this.phase = 'visual';
    }
    if (!this.inSight) this.lowestBlind = Math.min(this.lowestBlind, ac.altFt);
    if (!this.mapPassed) this.lowestBeforeMap = Math.min(this.lowestBeforeMap, ac.altFt);

    const floor = this.floorFt();
    if (this.fafPassedAt === null) {
      if (floor !== null) this.worstBelowInitial = Math.max(this.worstBelowInitial, floor - ac.altFt);
    } else if (!this.inSight && !this.mapPassed) {
      // Instrument flying on final: this is what the tracking scores are made of.
      if (floor !== null) this.worstBelowStepdown = Math.max(this.worstBelowStepdown, floor - ac.altFt);
      this.lateral.sum += Math.min(nav.finalDeviation, 2);
      this.lateral.n++;
      this.speed.sum += Math.abs(ac.iasKt - s.approachSpeedKt);
      this.speed.n++;
      if (nav.glidepathDeviation !== null && ac.altFt > minimumsFt) {
        this.vertical.sum += Math.min(Math.abs(nav.glidepathDeviation), 2);
        this.vertical.n++;
      }
    }

    // Endings.
    const frame = runwayFrame(here, runway.bearing);
    const height = ac.altFt - runway.elevationFt;
    if (this.inSight && this.lastAlong !== null && this.lastAlong > 0 && frame.along <= 0 && Math.abs(frame.cross) < 0.5) {
      this.landing = { heightFt: height, crossNm: frame.cross };
      this.outcome = height < 300 && Math.abs(frame.cross) < 0.08 ? 'landed' : 'unstable';
    } else if (height < 5) {
      this.outcome = this.inSight && frame.along < 0.2 && Math.abs(frame.cross) < 0.08 ? 'landed' : 'terrain';
    } else if (this.mapPassed && !this.inSight && distance(here, s.route[s.route.length - 1].fix) > OVERFLOWN_NM) {
      this.outcome = 'overflown';
    }
    this.lastAlong = frame.along;

    if (t - this.lastTrackAt >= TRACK_INTERVAL_SEC || this.outcome) {
      this.lastTrackAt = t;
      this.track.push([
        Math.round(ac.x * 1000) / 1000,
        Math.round(ac.y * 1000) / 1000,
        Math.round(ac.altFt),
        APPROACH_PHASES.indexOf(this.phase),
        Math.round(nav.distanceToGoNm * 100) / 100,
      ]);
    }
  }

  /** Moves on to the next leg once the active fix has gone by. */
  private sequence(here: { x: number; y: number }, t: number, baro: number): void {
    const route = this.s.route;
    for (;;) {
      const leg = route[this.activeIndex];
      const path = legPath(this.s, this.activeIndex);
      const dist = distance(here, leg.fix);
      // Remaining distance along the last stretch goes negative once abeam the fix.
      const abeam = positionOnPath(path.slice(-2), here).remainingNm <= 0 && dist < ABEAM_RADIUS_NM;
      if (dist >= FIX_RADIUS_NM && !abeam) return;

      if (this.activeIndex === this.faf) {
        this.fafPassedAt = t;
        this.baroAtFaf = baro;
        if (!this.inSight) this.phase = 'final';
      }
      if (this.activeIndex === route.length - 1) {
        this.mapPassed = true;
        return;
      }
      this.activeIndex++;
    }
  }

  /** The pilot starts the missed approach, which ends the flight. */
  goMissed(ac: AircraftState): void {
    if (this.outcome) return;
    this.missed = { altFt: ac.altFt, inSight: this.inSight, mapPassed: this.mapPassed, distanceToGoNm: this.distanceToGo };
    this.outcome = 'missed';
  }

  exportTrack(): number[][] {
    if (this.track.length <= MAX_TRACK_POINTS) return this.track.slice();
    const step = Math.ceil(this.track.length / MAX_TRACK_POINTS);
    return this.track.filter((_, i) => i % step === 0 || i === this.track.length - 1);
  }

  /** Scores the flight. `minimumsFt` and `baro` are the pilot's settings at the end. */
  finish(t: number, minimumsFt: number, baro: number): ApproachResult {
    const s = this.s;
    const outcome = this.outcome ?? 'abandoned';
    const onFinal = this.fafPassedAt !== null;
    const precision = s.procedure.glidepathDeg !== null;
    const criteria: Criterion[] = [];
    const notFlown = 'The final approach fix was not reached.';

    // Altimeter.
    const baroError = Math.abs((this.baroAtFaf ?? baro) - s.weather.altimeterInHg);
    criteria.push({
      key: 'altimeter',
      label: 'Altimeter set',
      maxPoints: 5,
      points: baroError < 0.015 ? 5 : 0,
      detail:
        baroError < 0.015
          ? `Set to ${s.weather.altimeterInHg.toFixed(2)} by the final approach fix.`
          : `${(this.baroAtFaf ?? baro).toFixed(2)} was set; the airport was reporting ${s.weather.altimeterInHg.toFixed(2)}, an error of about ${Math.round(baroError * 1000)} ft.`,
    });

    // Altitudes before the final approach fix.
    const below = Math.round(this.worstBelowInitial);
    criteria.push({
      key: 'altitudes',
      label: 'Altitudes before the final approach fix',
      maxPoints: 15,
      points: grade(this.worstBelowInitial, 50, 300, 15),
      detail: below > 20 ? `Got ${below} ft below a minimum altitude.` : 'Stayed at or above every minimum altitude.',
    });

    // Final approach course.
    const lateral = mean(this.lateral);
    criteria.push({
      key: 'lateral',
      label: 'Final approach course',
      maxPoints: 25,
      points: lateral === null ? 0 : grade(lateral, 0.2, 1, 25),
      detail:
        lateral === null
          ? onFinal
            ? 'No instrument flying was recorded on final.'
            : notFlown
          : s.procedure.type === 'NDB'
            ? `Averaged ${(lateral * 0.6).toFixed(2)} NM off the final track.`
            : `Averaged ${(lateral * 100).toFixed(0)}% of full-scale deflection.`,
    });

    // Descent.
    if (precision) {
      const vertical = mean(this.vertical);
      criteria.push({
        key: 'glidepath',
        label: 'Glidepath',
        maxPoints: 20,
        points: vertical === null ? 0 : grade(vertical, 0.25, 1, 20),
        detail: vertical === null ? (onFinal ? 'The glidepath was not flown.' : notFlown) : `Averaged ${(vertical * 100).toFixed(0)}% of full-scale deflection down to minimums.`,
      });
    } else {
      const stepdown = Math.round(this.worstBelowStepdown);
      const reached = this.lowestBeforeMap <= minimumsFt + 100;
      const descentPoints = onFinal ? grade(this.worstBelowStepdown, 20, 200, 10) + (reached ? 10 : 0) : 0;
      const parts = [
        stepdown > 20 ? `Got ${stepdown} ft below a step-down altitude.` : 'Stayed above the step-down altitudes.',
        reached
          ? 'Was down at the minimum descent altitude before the missed approach point.'
          : `Was still ${Math.round(this.lowestBeforeMap - minimumsFt)} ft above the minimum descent altitude at the missed approach point, too high to see the runway in time.`,
      ];
      criteria.push({
        key: 'descent',
        label: 'Descent on final',
        maxPoints: 20,
        points: descentPoints,
        detail: onFinal ? parts.join(' ') : notFlown,
      });
    }

    // Speed.
    const speed = mean(this.speed);
    criteria.push({
      key: 'speed',
      label: 'Speed on final',
      maxPoints: 10,
      points: speed === null ? 0 : grade(speed, 5, 20, 10),
      detail: speed === null ? notFlown : `Averaged ${speed.toFixed(0)} kt away from ${s.approachSpeedKt} kt.`,
    });

    criteria.push(this.decision(outcome, minimumsFt, precision));

    return {
      score: criteria.reduce((sum, c) => sum + c.points, 0),
      durationSec: Math.round(t),
      outcome,
      minimumsFt: Math.round(minimumsFt),
      criteria,
      track: this.exportTrack(),
    };
  }

  /** The decision at minimums: land only with the runway in sight, otherwise go missed, and never go below blind. */
  private decision(outcome: Outcome, minimumsFt: number, precision: boolean): Criterion {
    const base = { key: 'minimums', label: 'Minimums and the decision', maxPoints: 25 };
    const name = precision ? 'decision altitude' : 'minimum descent altitude';
    const bust = minimumsFt - this.lowestBlind;
    const busted = bust > (precision ? DA_DIP_FT : MDA_DIP_FT);
    const bustText = `Descended to ${Math.round(this.lowestBlind)} ft, ${Math.round(bust)} ft below the ${name} of ${Math.round(minimumsFt)} ft, without the runway in sight.`;
    const sighted = this.sightedAt === null ? '' : `The runway came into sight at ${Math.round(this.sightedAt)} ft. `;

    switch (outcome) {
      case 'landed':
        return busted
          ? { ...base, points: 0, detail: `${bustText} The landing does not make up for it.` }
          : { ...base, points: 25, detail: `${sighted}Continued to a landing with it in sight.` };
      case 'unstable': {
        const l = this.landing;
        const why = l ? `crossed the threshold ${Math.round(l.heightFt)} ft up and ${Math.round(Math.abs(l.crossNm) * 6076)} ft off the centreline` : 'not lined up to land';
        return { ...base, points: busted ? 0 : 10, detail: `${busted ? `${bustText} ` : sighted}Then ${why}; a missed approach was the better call.` };
      }
      case 'missed': {
        const m = this.missed!;
        if (busted) return { ...base, points: 5, detail: `${bustText} The missed approach came too late.` };
        if (m.inSight) return { ...base, points: 15, detail: `${sighted}Went missed with it in sight; a landing was available.` };
        const early = precision ? m.altFt > minimumsFt + 150 : !m.mapPassed && m.distanceToGoNm > 1;
        if (early) {
          const where = precision ? `${Math.round(m.altFt - minimumsFt)} ft above the ${name}` : `${m.distanceToGoNm.toFixed(1)} NM before the missed approach point`;
          return { ...base, points: 12, detail: `Went missed ${where}. Continuing to minimums might have shown the runway.` };
        }
        return { ...base, points: 25, detail: `No runway in sight at the ${precision ? name : 'missed approach point'}, and the missed approach was started on time.` };
      }
      case 'overflown':
        return { ...base, points: 0, detail: `${busted ? `${bustText} ` : ''}Flew on past the missed approach point with no runway in sight and no missed approach.` };
      case 'terrain':
        return { ...base, points: 0, detail: 'The aircraft reached the ground without a runway under it.' };
      case 'abandoned':
        return { ...base, points: 0, detail: 'The flight was ended before the approach was finished.' };
    }
  }
}
