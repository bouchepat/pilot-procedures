import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  type AircraftState,
  type Controls,
  computeNav,
  indicatedAltitude,
  initialState,
  speedForThrottle,
  stepAircraft,
  throttleForSpeed,
} from './core/flight-model';
import { bearing3, clamp, fixLabel, fixPosition, mmss, norm360, outboundCourse, zuluClock } from './core/hold-math';
import { HoldTracker, TARGET_LAPS } from './core/hold-tracker';
import type { Difficulty, FixKind, HoldEntry, HoldPhase, HoldResult, HoldScenario } from './core/models';
import { HoldDebrief } from './hold-debrief';
import { HoldMap } from './hold-map';
import { HoldsApi } from './holds-api';
import { AirspeedIndicator } from '../instruments/airspeed';
import { Altimeter } from '../instruments/altimeter';
import { AttitudeIndicator } from '../instruments/attitude';
import { Hsi } from '../instruments/hsi';
import { Knob } from '../instruments/knob';
import { TurnCoordinator } from '../instruments/turn-coordinator';
import { VerticalSpeedIndicator } from '../instruments/vertical-speed';

const CRUISE_KT = 110;
const STEP = 0.05;
const PHASE_NAMES: Record<HoldPhase, string> = {
  approach: 'Direct to the fix',
  entry: 'Entry',
  inbound: 'Inbound leg',
  outboundTurn: 'Outbound turn',
  outbound: 'Outbound leg',
  inboundTurn: 'Inbound turn',
};

type Stage = 'loading' | 'failed' | 'briefing' | 'flying' | 'debrief';

@Component({
  selector: 'app-hold-trainer',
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
    HoldMap,
    HoldDebrief,
  ],
  templateUrl: './hold-trainer.html',
  host: {
    '(window:keydown)': 'onKeyDown($event)',
    '(window:keyup)': 'onKeyUp($event)',
    '(window:blur)': 'held.clear()',
  },
})
export class HoldTrainer {
  private readonly api = inject(HoldsApi);

  // Scenario and session.
  protected readonly stage = signal<Stage>('loading');
  protected readonly scenario = signal<HoldScenario | null>(null);
  protected readonly difficulty = signal<Difficulty | 'any'>('any');
  protected readonly fixKind = signal<FixKind | 'any'>('any');
  protected readonly aids = signal(true);
  protected readonly running = signal(false);
  protected readonly timeScale = signal(1);
  protected readonly result = signal<HoldResult | null>(null);
  protected readonly saveState = signal<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  // Aircraft and cockpit settings.
  protected readonly ac = signal<AircraftState | null>(null);
  protected readonly course = signal(360);
  protected readonly headingBug = signal(360);
  protected readonly baro = signal(29.92);
  protected readonly throttle = signal(throttleForSpeed(CRUISE_KT));
  protected readonly headingMode = signal(true);
  protected readonly altitudeHold = signal(true);
  protected readonly simTime = signal(0);
  protected readonly stopwatch = signal(0);
  protected readonly stopwatchRunning = signal(false);

  // Progress through the hold, mirrored from the tracker each frame.
  protected readonly phase = signal<HoldPhase>('approach');
  protected readonly crossings = signal(0);
  protected readonly lapsDone = signal(0);
  protected readonly legTimer = signal<number | null>(null);
  protected readonly answer = signal<HoldEntry | null>(null);
  protected readonly track = signal<number[][]>([]);

  protected readonly entries: HoldEntry[] = ['direct', 'teardrop', 'parallel'];
  protected readonly targetLaps = TARGET_LAPS;
  protected readonly held = new Set<string>();

  private tracker: HoldTracker | null = null;
  private fix = { x: 0, y: 0 };
  private lastFrame = 0;
  private lastTrackPush = 0;
  private raf = 0;

  // ---- Derived instrument values -------------------------------------------------

  protected readonly nav = computed(() => {
    const ac = this.ac();
    const s = this.scenario();
    return ac && s ? computeNav(ac, s, this.fix, this.course()) : null;
  });

  protected readonly shownAltitude = computed(() => {
    const ac = this.ac();
    const s = this.scenario();
    return ac && s ? indicatedAltitude(ac.altFt, this.baro(), s.weather.altimeterInHg) : 0;
  });

  protected readonly fixName = computed(() => {
    const s = this.scenario();
    return s ? fixLabel(s) : '';
  });

  protected readonly clock = computed(() => {
    const s = this.scenario();
    return s ? zuluClock(s.timeNowZ, this.simTime()) : '';
  });

  protected readonly dme = computed(() => {
    const nav = this.nav();
    const s = this.scenario();
    if (!nav || !s || s.fix.kind === 'NDB') return { nm: '--.-', kt: '---', min: '--' };
    const minutes = nav.dmeKt > 20 ? (nav.dmeNm / nav.dmeKt) * 60 : null;
    return {
      nm: nav.dmeNm.toFixed(1),
      kt: String(Math.round(nav.dmeKt)).padStart(3, '0'),
      min: minutes === null || minutes > 99 ? '--' : String(Math.round(minutes)).padStart(2, '0'),
    };
  });

  protected readonly throttleSpeed = computed(() => Math.round(speedForThrottle(this.throttle())));
  protected readonly stopwatchText = computed(() => mmss(this.stopwatch()));
  protected readonly legTimerText = computed(() => {
    const t = this.legTimer();
    return t === null ? null : mmss(t);
  });
  protected readonly phaseName = computed(() => PHASE_NAMES[this.phase()]);
  protected readonly mapAircraft = computed(() => {
    const ac = this.ac();
    return ac ? { x: ac.x, y: ac.y, heading: ac.heading } : null;
  });

  /** Plain-language prompt for the current phase. Only shown with training aids on. */
  protected readonly coach = computed(() => {
    const s = this.scenario();
    const nav = this.nav();
    if (!s || !nav) return '';
    const inbound = bearing3(s.inboundCourse);
    const outbound = bearing3(outboundCourse(s));
    const turn = s.turns;
    const opposite = turn === 'right' ? 'left' : 'right';
    const legText = s.leg.type === 'time' ? 'one minute' : `${s.leg.nm} NM`;

    switch (this.phase()) {
      case 'approach':
        return `Fly direct to ${this.fixName()}, ${nav.distanceToFixNm.toFixed(1)} NM ahead. Slow to ${s.holdSpeedKt} kt, set the altimeter and the inbound course, and choose your entry before the fix.`;
      case 'entry': {
        const entry = this.tracker?.entryAtFix?.entry ?? 'direct';
        const teardropHeading = bearing3(outboundCourse(s) + (turn === 'right' ? -30 : 30));
        if (entry === 'teardrop') {
          return `Teardrop entry: fly heading ${teardropHeading} for one minute, then turn ${turn} to intercept the ${inbound} course inbound.`;
        }
        if (entry === 'parallel') {
          return `Parallel entry: turn to heading ${outbound} and fly one minute, then turn ${opposite} to intercept the ${inbound} course inbound.`;
        }
        return `Direct entry: turn ${turn} to heading ${outbound}, fly outbound for ${legText}, then turn ${turn} to the ${inbound} course inbound.`;
      }
      case 'outboundTurn':
        return `Standard-rate ${turn} turn to heading ${outbound}. Start timing abeam the fix.`;
      case 'outbound':
        return `Outbound on ${outbound} for ${legText}. Apply about three times your inbound wind correction, the opposite way.`;
      case 'inboundTurn':
        return `Turn ${turn} to intercept the ${inbound} course inbound.`;
      case 'inbound':
        return `Inbound on ${inbound}. Keep the needle centred and note the time to the fix: adjust the next outbound leg to make this one ${legText === 'one minute' ? '60 s' : 'end at the fix'}.`;
    }
  });

  constructor() {
    this.loadScenario();
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    inject(DestroyRef).onDestroy(() => {
      cancelAnimationFrame(this.raf);
      globalThis.speechSynthesis?.cancel();
    });
  }

  // ---- Session ---------------------------------------------------------------------

  protected loadScenario(): void {
    this.stage.set('loading');
    globalThis.speechSynthesis?.cancel();
    const difficulty = this.difficulty();
    const fixKind = this.fixKind();
    this.api
      .newScenario({
        ...(difficulty === 'any' ? {} : { difficulty }),
        ...(fixKind === 'any' ? {} : { fixKind }),
      })
      .subscribe({
        next: (scenario) => this.begin(scenario),
        error: () => this.stage.set('failed'),
      });
  }

  /** Puts the aircraft back at the start of the given scenario. */
  protected begin(scenario: HoldScenario): void {
    this.fix = fixPosition(scenario);
    this.tracker = new HoldTracker(scenario);
    this.scenario.set(scenario);
    this.ac.set(initialState(scenario, this.fix, CRUISE_KT));
    this.course.set(360);
    this.headingBug.set(Math.round(scenario.start.heading) || 360);
    this.baro.set(29.92);
    this.throttle.set(throttleForSpeed(CRUISE_KT));
    this.headingMode.set(true);
    this.altitudeHold.set(true);
    this.simTime.set(0);
    this.stopwatch.set(0);
    this.stopwatchRunning.set(false);
    this.phase.set('approach');
    this.crossings.set(0);
    this.lapsDone.set(0);
    this.legTimer.set(null);
    this.answer.set(null);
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

  protected endFlight(): void {
    const scenario = this.scenario();
    if (!this.tracker || !scenario || this.stage() !== 'flying') return;
    this.running.set(false);
    const result = this.tracker.finish(this.simTime(), this.baro());
    this.result.set(result);
    this.track.set(result.track);
    this.stage.set('debrief');
    this.save(scenario, result);
  }

  protected save(scenario: HoldScenario, result: HoldResult): void {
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

  protected chooseEntry(entry: HoldEntry): void {
    if (this.crossings() > 0 || !this.tracker) return;
    this.answer.set(entry);
    this.tracker.answer = entry;
  }

  protected readClearance(): void {
    const s = this.scenario();
    const synth = globalThis.speechSynthesis;
    if (!s || !synth) return;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(s.clearance.replace(/C-G/, 'Charlie Golf '));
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
    while (remaining > 1e-6) {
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
        altitudeTarget: scenario.altitudeFt,
        baro: this.baro(),
      };
      ac = stepAircraft(ac, controls, scenario.weather, dt);
      t += dt;
      tracker.update(ac, t);
    }

    if (this.stopwatchRunning()) this.stopwatch.update((v) => v + seconds);
    if (bug !== this.headingBug()) this.headingBug.set(bug || 360);
    this.ac.set(ac);
    this.simTime.set(t);
    this.phase.set(tracker.phase);
    this.crossings.set(tracker.crossings);
    this.lapsDone.set(tracker.laps.length);
    this.legTimer.set(tracker.legStartedAt === null ? null : t - tracker.legStartedAt);
    if (t - this.lastTrackPush >= 1) {
      this.lastTrackPush = t;
      this.track.set(tracker.exportTrack());
    }
    if (tracker.complete) this.endFlight();
  }
}
