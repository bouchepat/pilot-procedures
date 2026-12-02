import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  type AircraftState,
  type Controls,
  indicatedAltitude,
  levelState,
  speedForThrottle,
  stepAircraft,
  throttleForSpeed,
} from '../holds/core/flight-model';
import { bearing3, clamp, mmss, norm360, zuluClock } from '../holds/core/hold-math';
import { AirspeedIndicator } from '../instruments/airspeed';
import { Altimeter } from '../instruments/altimeter';
import { AttitudeIndicator } from '../instruments/attitude';
import { Hsi } from '../instruments/hsi';
import { Knob } from '../instruments/knob';
import { TurnCoordinator } from '../instruments/turn-coordinator';
import { VerticalSpeedIndicator } from '../instruments/vertical-speed';
import { ApproachDebrief } from './approach-debrief';
import { ApproachMap } from './approach-map';
import { ApproachesApi, type ScenarioRequest } from './approaches-api';
import { computeApproachNav, fafIndex } from './core/approach-nav';
import { ApproachTracker } from './core/approach-tracker';
import type {
  AirportMatch,
  ApproachPhase,
  ApproachResult,
  ApproachScenario,
  ApproachType,
  Difficulty,
  NavDataStatus,
  ProcedureSummary,
  StartMode,
} from './core/models';
import { Windscreen } from './windscreen';

const CRUISE_KT = 110;
const STEP = 0.05;
const PHASE_NAMES: Record<ApproachPhase, string> = {
  initial: 'To the final approach fix',
  final: 'Final approach',
  visual: 'Runway in sight',
};

type Stage = 'loading' | 'waiting' | 'failed' | 'briefing' | 'flying' | 'debrief';

@Component({
  selector: 'app-approach-trainer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    AirspeedIndicator,
    AttitudeIndicator,
    Altimeter,
    TurnCoordinator,
    Hsi,
    VerticalSpeedIndicator,
    Knob,
    Windscreen,
    ApproachMap,
    ApproachDebrief,
  ],
  templateUrl: './approach-trainer.html',
  host: {
    '(window:keydown)': 'onKeyDown($event)',
    '(window:keyup)': 'onKeyUp($event)',
    '(window:blur)': 'held.clear()',
  },
})
export class ApproachTrainer {
  private readonly api = inject(ApproachesApi);

  // What to draw the next approach from.
  protected readonly difficulty = signal<Difficulty | 'any'>('any');
  protected readonly type = signal<ApproachType | 'any'>('any');
  protected readonly startMode = signal<StartMode | 'any'>('any');
  protected readonly airportText = signal('');
  protected readonly airportMatches = signal<AirportMatch[]>([]);
  protected readonly procedures = signal<ProcedureSummary[]>([]);
  protected readonly procedureKey = signal('any');
  protected readonly navData = signal<NavDataStatus | null>(null);

  // Session.
  protected readonly stage = signal<Stage>('loading');
  protected readonly failure = signal('');
  protected readonly scenario = signal<ApproachScenario | null>(null);
  protected readonly aids = signal(true);
  protected readonly running = signal(false);
  protected readonly timeScale = signal(1);
  protected readonly result = signal<ApproachResult | null>(null);
  protected readonly saveState = signal<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  // Aircraft and cockpit settings.
  protected readonly ac = signal<AircraftState | null>(null);
  protected readonly course = signal(360);
  protected readonly headingBug = signal(360);
  protected readonly baro = signal(29.92);
  protected readonly altitudeSelect = signal(3000);
  protected readonly verticalSpeed = signal(500);
  protected readonly minimums = signal(0);
  protected readonly throttle = signal(throttleForSpeed(CRUISE_KT));
  protected readonly headingMode = signal(true);
  protected readonly altitudeHold = signal(true);
  protected readonly simTime = signal(0);
  protected readonly stopwatch = signal(0);
  protected readonly stopwatchRunning = signal(false);

  // Progress, mirrored from the tracker each frame.
  protected readonly phase = signal<ApproachPhase>('initial');
  protected readonly activeIndex = signal(0);
  protected readonly inSight = signal(false);
  protected readonly track = signal<number[][]>([]);

  protected readonly held = new Set<string>();

  private tracker: ApproachTracker | null = null;
  private lastFrame = 0;
  private lastTrackPush = 0;
  private raf = 0;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private waitTimer: ReturnType<typeof setTimeout> | null = null;

  // ---- Derived instrument values -------------------------------------------------

  protected readonly nav = computed(() => {
    const ac = this.ac();
    const s = this.scenario();
    return ac && s ? computeApproachNav(ac, s, this.activeIndex(), this.course()) : null;
  });

  protected readonly shownAltitude = computed(() => {
    const ac = this.ac();
    const s = this.scenario();
    return ac && s ? indicatedAltitude(ac.altFt, this.baro(), s.weather.altimeterInHg) : 0;
  });

  protected readonly isGps = computed(() => this.scenario()?.procedure.type === 'RNAV');

  protected readonly clock = computed(() => {
    const s = this.scenario();
    return s ? zuluClock(s.timeNowZ, this.simTime()) : '';
  });

  protected readonly dme = computed(() => {
    const nav = this.nav();
    if (!nav || nav.dmeNm === null || nav.dmeKt === null) return null;
    const minutes = nav.dmeKt > 20 ? (nav.dmeNm / nav.dmeKt) * 60 : null;
    return {
      nm: nav.dmeNm.toFixed(1),
      kt: String(Math.round(nav.dmeKt)).padStart(3, '0'),
      min: minutes === null || minutes > 99 ? '--' : String(Math.round(minutes)).padStart(2, '0'),
    };
  });

  protected readonly throttleSpeed = computed(() => Math.round(speedForThrottle(this.throttle())));
  protected readonly stopwatchText = computed(() => mmss(this.stopwatch()));
  protected readonly phaseName = computed(() => PHASE_NAMES[this.phase()]);

  protected readonly mapAircraft = computed(() => {
    const ac = this.ac();
    const nav = this.nav();
    return ac && nav ? { x: ac.x, y: ac.y, heading: ac.heading, altFt: ac.altFt, distanceToGoNm: nav.distanceToGoNm } : null;
  });

  protected readonly cycleText = computed(() => {
    const status = this.navData();
    if (!status?.cycle) return '';
    return `FAA cycle ${status.cycle}, effective ${status.effectiveDate}, ${status.procedureCount.toLocaleString('en-US')} approaches`;
  });

  /** The facts a pilot briefs before the approach, from the published procedure. */
  protected readonly briefing = computed(() => {
    const s = this.scenario();
    if (!s) return [];
    const p = s.procedure;
    const faf = s.route[fafIndex(s.route)];
    const rows: { label: string; value: string }[] = [];
    if (p.navaid) {
      const unit = p.navaid.kind === 'NDB' ? 'kHz' : 'MHz';
      rows.push({ label: p.navaid.kind === 'NDB' ? 'ADF' : 'NAV 1', value: `${p.navaid.ident} ${p.navaid.frequency} ${unit}` });
    } else {
      rows.push({ label: 'Navigation', value: p.glidepathDeg === null ? 'GPS, lateral guidance only' : 'GPS with a glidepath (LPV)' });
    }
    rows.push({ label: 'Final approach course', value: `${bearing3(p.finalCourse)}°` });
    rows.push({ label: 'Final approach fix', value: `${faf.fix.ident}${faf.minAltFt === null ? '' : ` at or above ${faf.minAltFt} ft`}` });
    if (p.glidepathDeg !== null) rows.push({ label: 'Glidepath', value: `${p.glidepathDeg.toFixed(2)}°, about ${this.descentRate(p.glidepathDeg)} fpm at ${s.approachSpeedKt} kt` });
    rows.push({ label: 'Runway', value: `${p.runway.ident}, threshold ${p.runway.elevationFt} ft, ${p.runway.lengthFt.toLocaleString('en-US')} ft long` });
    rows.push({ label: 'Missed approach', value: p.missed });
    return rows;
  });

  /** Plain-language prompt for the current phase. Only shown with training aids on. */
  protected readonly coach = computed(() => {
    const s = this.scenario();
    const nav = this.nav();
    if (!s || !nav) return '';
    const p = s.procedure;
    const course = bearing3(p.finalCourse);
    const mins = `${s.minimums.kind} ${Math.round(this.minimums())}`;
    const floor = this.tracker?.floorFt() ?? null;
    const next = `${nav.activeFix.ident} is ${nav.distanceToFixNm.toFixed(1)} NM ahead${floor === null ? '' : `, at or above ${floor} ft`}.`;

    switch (this.phase()) {
      case 'initial': {
        const setUp =
          p.type === 'RNAV'
            ? 'The GPS sets the course for each leg.'
            : p.type === 'NDB'
              ? `Track ${course} to the runway using the bearing pointer.`
              : `Set the course to ${course}.`;
        const how =
          s.startMode === 'vectors'
            ? `Hold heading ${bearing3(s.start.heading)} until the needle comes alive, then turn onto ${course}.`
            : `Fly the procedure fix by fix, descending only once past each one.`;
        return `${next} ${how} ${setUp} Set the altimeter and slow to ${s.approachSpeedKt} kt.`;
      }
      case 'final':
        if (p.glidepathDeg !== null) {
          return `Follow the glidepath down at about ${this.descentRate(p.glidepathDeg)} fpm: set ${Math.round(this.minimums())} ft and adjust the vertical speed to keep the pointer centred. At ${mins} with no runway in sight, go missed.`;
        }
        return floor === null
          ? `Descend to ${mins} and stay there. ${nav.distanceToGoNm.toFixed(1)} NM to the missed approach point: with no runway in sight there, go missed.`
          : `${next} Descend no lower than ${floor} ft until past it, then to ${mins}.`;
      case 'visual':
        return 'Runway in sight. Leave the instruments for the view ahead and continue to the threshold.';
    }
  });

  constructor() {
    this.loadScenario();
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    inject(DestroyRef).onDestroy(() => {
      cancelAnimationFrame(this.raf);
      if (this.searchTimer) clearTimeout(this.searchTimer);
      if (this.waitTimer) clearTimeout(this.waitTimer);
      globalThis.speechSynthesis?.cancel();
    });
  }

  private descentRate(angleDeg: number): number {
    const s = this.scenario();
    return Math.round(((s?.approachSpeedKt ?? 90) * 101.27 * Math.tan((angleDeg * Math.PI) / 180)) / 10) * 10;
  }

  // ---- Choosing an approach --------------------------------------------------------

  /** The airport identifier typed, once it is one the data has. */
  private chosenAirport(): string | null {
    const text = this.airportText().trim().toUpperCase();
    return this.airportMatches().some((m) => m.ident === text) ? text : null;
  }

  protected onAirportText(text: string): void {
    this.airportText.set(text);
    this.procedures.set([]);
    this.procedureKey.set('any');
    if (this.searchTimer) clearTimeout(this.searchTimer);
    const query = text.trim();
    if (query.length < 2) {
      this.airportMatches.set([]);
      return;
    }
    this.searchTimer = setTimeout(() => {
      this.api.searchAirports(query).subscribe({
        next: (matches) => {
          // Ignore answers to text the pilot has since changed.
          if (this.airportText().trim() !== query) return;
          this.airportMatches.set(matches);
          const airport = this.chosenAirport();
          if (airport) this.api.procedures(airport).subscribe({ next: (list) => this.procedures.set(list), error: () => this.procedures.set([]) });
        },
        error: () => this.airportMatches.set([]),
      });
    }, 250);
  }

  protected loadScenario(): void {
    this.stage.set('loading');
    globalThis.speechSynthesis?.cancel();
    if (this.waitTimer) clearTimeout(this.waitTimer);
    const request: ScenarioRequest = {};
    const difficulty = this.difficulty();
    const type = this.type();
    const start = this.startMode();
    const typed = this.airportText().trim().toUpperCase();
    if (difficulty !== 'any') request.difficulty = difficulty;
    if (start !== 'any') request.start = start;
    if (this.procedureKey() !== 'any') request.procedure = this.procedureKey();
    else {
      if (type !== 'any') request.type = type;
      if (/^[A-Z0-9]{3,4}$/.test(typed)) request.airport = typed;
    }

    this.api.navData().subscribe({ next: (status) => this.navData.set(status), error: () => undefined });
    this.api.newScenario(request).subscribe({
      next: (scenario) => this.begin(scenario),
      error: (error: HttpErrorResponse) => {
        if (error.status === 503) {
          // The server is still loading the FAA data; look again shortly.
          this.stage.set('waiting');
          this.waitTimer = setTimeout(() => this.loadScenario(), 4000);
          return;
        }
        const message = (error.error as { message?: unknown } | null)?.message;
        this.failure.set(
          error.status === 404 && typeof message === 'string'
            ? `${message}. Change the choices above and try again.`
            : 'The approach could not be loaded because the API did not answer. Check that the API and database are running, then try again.',
        );
        this.stage.set('failed');
      },
    });
  }

  /** Puts the aircraft back at the start of the given scenario. */
  protected begin(scenario: ApproachScenario): void {
    this.tracker = new ApproachTracker(scenario);
    this.scenario.set(scenario);
    this.ac.set(levelState({ x: scenario.start.x, y: scenario.start.y, altFt: scenario.start.altitudeFt, heading: scenario.start.heading }, CRUISE_KT));
    this.course.set(360);
    this.headingBug.set(Math.round(scenario.start.heading) || 360);
    this.baro.set(29.92);
    this.altitudeSelect.set(scenario.start.altitudeFt);
    this.verticalSpeed.set(500);
    this.minimums.set(scenario.minimums.altitudeFt);
    this.throttle.set(throttleForSpeed(CRUISE_KT));
    this.headingMode.set(true);
    this.altitudeHold.set(true);
    this.simTime.set(0);
    this.stopwatch.set(0);
    this.stopwatchRunning.set(false);
    this.phase.set('initial');
    this.activeIndex.set(0);
    this.inSight.set(false);
    this.track.set([]);
    this.result.set(null);
    this.saveState.set('idle');
    this.lastTrackPush = 0;
    this.running.set(false);
    this.stage.set('briefing');
  }

  protected startFlying(): void {
    this.stage.set('flying');
    this.running.set(true);
  }

  protected togglePause(): void {
    if (this.stage() === 'flying') this.running.update((v) => !v);
  }

  protected goMissed(): void {
    const ac = this.ac();
    if (!this.tracker || !ac || this.stage() !== 'flying') return;
    this.tracker.goMissed(ac);
    this.endFlight();
  }

  protected endFlight(): void {
    const scenario = this.scenario();
    if (!this.tracker || !scenario || this.stage() !== 'flying') return;
    this.running.set(false);
    const result = this.tracker.finish(this.simTime(), this.minimums(), this.baro());
    this.result.set(result);
    this.track.set(result.track);
    this.stage.set('debrief');
    this.save(scenario, result);
  }

  protected save(scenario: ApproachScenario, result: ApproachResult): void {
    this.saveState.set('saving');
    this.api.saveAttempt(scenario.id, result).subscribe({
      next: () => this.saveState.set('saved'),
      error: () => this.saveState.set('failed'),
    });
  }

  protected retrySave(): void {
    const scenario = this.scenario();
    const result = this.result();
    if (scenario && result) this.save(scenario, result);
  }

  protected readClearance(): void {
    const s = this.scenario();
    const synth = globalThis.speechSynthesis;
    if (!s || !synth) return;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(s.clearance.replace(/RWY/g, 'runway'));
    utterance.rate = 0.95;
    synth.speak(utterance);
  }

  // ---- Cockpit controls ------------------------------------------------------------

  protected turnCourse(by: number): void {
    this.course.update((v) => norm360(v + by) || 360);
  }

  protected turnBug(by: number): void {
    this.headingBug.update((v) => norm360(v + by) || 360);
  }

  protected turnBaro(by: number): void {
    this.baro.update((v) => Math.round(clamp(v + by, 28.0, 31.0) * 100) / 100);
  }

  protected turnAltitude(by: number): void {
    this.altitudeSelect.update((v) => clamp(Math.round((v + by) / 10) * 10, 0, 18000));
  }

  protected turnVerticalSpeed(by: number): void {
    this.verticalSpeed.update((v) => clamp(v + by, 100, 1500));
  }

  protected turnMinimums(by: number): void {
    this.minimums.update((v) => clamp(v + by, -1000, 18000));
  }

  protected setThrottle(value: number): void {
    this.throttle.set(clamp(value, 0, 1));
  }

  protected toggleHeadingMode(): void {
    const ac = this.ac();
    // Engage on the present heading so the aircraft does not lurch.
    if (!this.headingMode() && ac) this.headingBug.set(Math.round(ac.heading) || 360);
    this.headingMode.update((v) => !v);
  }

  protected toggleStopwatch(): void {
    this.stopwatchRunning.update((v) => !v);
  }

  protected resetStopwatch(): void {
    this.stopwatch.set(0);
  }

  protected onKeyDown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) && (target as HTMLInputElement).type !== 'range') return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (this.stage() !== 'flying' && this.stage() !== 'briefing') return;

    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const big = event.shiftKey ? 10 : 1;
    let handled = true;
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown':
        this.held.add(key);
        break;
      case 'q':
        this.turnCourse(-big);
        break;
      case 'e':
        this.turnCourse(big);
        break;
      case 'b':
        this.turnBaro(-0.01 * big);
        break;
      case 'n':
        this.turnBaro(0.01 * big);
        break;
      case '[':
      case '{':
        this.turnAltitude(-100 * big);
        break;
      case ']':
      case '}':
        this.turnAltitude(100 * big);
        break;
      case ',':
      case '<':
        this.turnVerticalSpeed(-100);
        break;
      case '.':
      case '>':
        this.turnVerticalSpeed(100);
        break;
      case '-':
      case '_':
        this.setThrottle(this.throttle() - 0.02);
        break;
      case '=':
      case '+':
        this.setThrottle(this.throttle() + 0.02);
        break;
      case 't':
        this.toggleStopwatch();
        break;
      case 'r':
        this.resetStopwatch();
        break;
      case 'h':
        this.toggleHeadingMode();
        break;
      case 'a':
        this.altitudeHold.update((v) => !v);
        break;
      case 'p':
        this.togglePause();
        break;
      case 'g':
        this.goMissed();
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  }

  protected onKeyUp(event: KeyboardEvent): void {
    this.held.delete(event.key);
  }

  // ---- Simulation loop -------------------------------------------------------------

  private readonly frame = (now: number): void => {
    // Cap the step so a background tab does not fast-forward the flight on return.
    const elapsed = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (this.running() && this.stage() === 'flying') this.advance(elapsed * this.timeScale());
    this.raf = requestAnimationFrame(this.frame);
  };

  private advance(seconds: number): void {
    const scenario = this.scenario();
    const tracker = this.tracker;
    let ac = this.ac();
    if (!scenario || !tracker || !ac) return;

    const left = this.held.has('ArrowLeft') ? 1 : 0;
    const right = this.held.has('ArrowRight') ? 1 : 0;
    const up = this.held.has('ArrowUp') ? 1 : 0;
    const down = this.held.has('ArrowDown') ? 1 : 0;

    let t = this.simTime();
    let bug = this.headingBug();
    let remaining = seconds;
    while (remaining > 1e-6 && !tracker.complete) {
      const dt = Math.min(STEP, remaining);
      remaining -= dt;
      // In heading mode the arrow keys spin the bug instead of rolling the aircraft.
      if (this.headingMode()) bug = norm360(bug + (right - left) * 30 * dt);
      const controls: Controls = {
        roll: right - left,
        // Arrow up pushes the nose down, like a yoke.
        pitch: down - up,
        throttle: this.throttle(),
        headingMode: this.headingMode(),
        headingBug: bug,
        altitudeHold: this.altitudeHold(),
        altitudeTarget: this.altitudeSelect(),
        baro: this.baro(),
        maxVsFpm: this.verticalSpeed(),
      };
      ac = stepAircraft(ac, controls, scenario.weather, dt);
      t += dt;
      tracker.update(ac, t, this.minimums(), this.baro());
    }

    if (this.stopwatchRunning()) this.stopwatch.update((v) => v + seconds);
    if (bug !== this.headingBug()) this.headingBug.set(bug || 360);
    this.ac.set(ac);
    this.simTime.set(t);
    this.phase.set(tracker.phase);
    this.activeIndex.set(tracker.activeIndex);
    this.inSight.set(tracker.inSight);
    // A GPS sets the course pointer to the leg being flown.
    if (this.isGps()) this.course.set(Math.round(this.nav()?.desiredTrack ?? this.course()) || 360);
    if (t - this.lastTrackPush >= 1) {
      this.lastTrackPush = t;
      this.track.set(tracker.exportTrack());
    }
    if (tracker.complete) this.endFlight();
  }
}
